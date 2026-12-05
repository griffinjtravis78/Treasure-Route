-- Booth Bingo: phone-only cards, first to finish wins, 15 minutes to claim, then the prize rolls to the next finisher.

-- ---------------------------------------------------------------- schema
alter table public.games
  add column market_id uuid references public.markets(id) on delete cascade,
  add column pattern text not null default 'line' check (pattern in ('line','four_corners','x','blackout')),
  add column claim_minutes integer not null default 15 check (claim_minutes between 1 and 120);

-- Cards and the winner queue are read only through functions below (no table grants).
create table public.bingo_cards (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  size integer not null check (size in (3, 4, 5)),
  squares uuid[] not null,          -- storefront ids, row by row; null = FREE square
  marked boolean[] not null,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (game_id, user_id)
);
alter table public.bingo_cards enable row level security;

create table public.bingo_winners (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  place integer not null,
  finished_at timestamptz not null default now(),
  status text not null default 'waiting' check (status in ('waiting','offered','claimed','expired','skipped')),
  skip_reason text,
  offered_at timestamptz, claim_deadline timestamptz, claimed_at timestamptz,
  coupon_serial text,
  unique (game_id, user_id), unique (game_id, place)
);
alter table public.bingo_winners enable row level security;
create index bingo_winners_game on public.bingo_winners (game_id, status, place);

-- ---------------------------------------------------------------- helpers
create or replace function app.bingo_is_complete(p_marked boolean[], p_size integer, p_pattern text) returns boolean
language plpgsql immutable set search_path = '' as $$
declare r integer; c integer; ok boolean; n integer := p_size;
begin
  if p_pattern = 'blackout' then return not (false = any(p_marked)); end if;
  if p_pattern = 'four_corners' then
    return p_marked[1] and p_marked[n] and p_marked[n*(n-1)+1] and p_marked[n*n];
  end if;
  -- diagonals (used by 'line' and 'x')
  ok := true; for r in 0..n-1 loop ok := ok and p_marked[r*n + r + 1]; end loop;
  if p_pattern = 'x' then
    if not ok then return false; end if;
    ok := true; for r in 0..n-1 loop ok := ok and p_marked[r*n + (n-1-r) + 1]; end loop;
    return ok;
  end if;
  if ok then return true; end if;
  ok := true; for r in 0..n-1 loop ok := ok and p_marked[r*n + (n-1-r) + 1]; end loop;
  if ok then return true; end if;
  for r in 0..n-1 loop
    ok := true; for c in 0..n-1 loop ok := ok and p_marked[r*n + c + 1]; end loop;
    if ok then return true; end if;
  end loop;
  for c in 0..n-1 loop
    ok := true; for r in 0..n-1 loop ok := ok and p_marked[r*n + c + 1]; end loop;
    if ok then return true; end if;
  end loop;
  return false;
end $$;

-- Give the current user a card for this game (or return the one they have).
create or replace function app.bingo_join(p_game_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_game public.games; v_id uuid; v_n integer; v_size integer; v_need integer; v_ids uuid[]; v_sq uuid[] := '{}'; v_mk boolean[] := '{}'; i integer; j integer := 1;
begin
  if auth.uid() is null then raise exception 'Please sign in to play'; end if;
  select id into v_id from public.bingo_cards where game_id = p_game_id and user_id = auth.uid();
  if found then return v_id; end if;
  select * into v_game from public.games where id = p_game_id;
  if not found or v_game.game_type <> 'booth_bingo' then raise exception 'Game not found'; end if;
  if v_game.status not in ('live','scheduled','paused') then raise exception 'This game is not open'; end if;
  if v_game.window_end is not null and now() > v_game.window_end then raise exception 'This game has ended'; end if;
  select count(*) into v_n from public.storefronts where market_id = v_game.market_id and status = 'active';
  v_size := case when v_n >= 24 then 5 when v_n >= 16 then 4 when v_n >= 8 then 3 else 0 end;
  if v_size = 0 then raise exception 'This Market needs at least 8 booths for Booth Bingo'; end if;
  v_need := case v_size when 4 then 16 else v_size * v_size - 1 end;   -- 3x3 and 5x5 have a FREE center
  select array_agg(id) into v_ids from (select id from public.storefronts
    where market_id = v_game.market_id and status = 'active' order by random() limit v_need) s;
  for i in 1..v_size*v_size loop
    if v_size <> 4 and i = (v_size*v_size + 1) / 2 then
      v_sq := v_sq || null::uuid; v_mk := v_mk || true;
    else
      v_sq := v_sq || v_ids[j]; v_mk := v_mk || false; j := j + 1;
    end if;
  end loop;
  insert into public.bingo_cards (game_id, user_id, size, squares, marked)
    values (p_game_id, auth.uid(), v_size, v_sq, v_mk) returning id into v_id;
  return v_id;
end $$;

-- Move the prize along: expire a missed claim, skip ineligible finishers, offer it to the next one.
create or replace function app.bingo_advance(p_game_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_game public.games; w public.bingo_winners; v_age boolean;
begin
  select * into v_game from public.games where id = p_game_id for update;
  if not found or v_game.game_type <> 'booth_bingo' or v_game.status = 'cancelled' then return; end if;
  if exists (select 1 from public.bingo_winners where game_id = p_game_id and status = 'claimed') then return; end if;

  for w in select * from public.bingo_winners where game_id = p_game_id and status = 'offered' and claim_deadline <= now() loop
    update public.bingo_winners set status = 'expired' where id = w.id;
    insert into public.notifications (user_id, title, body) values (w.user_id, 'Bingo prize claim window closed',
      'Your ' || v_game.claim_minutes || ' minutes to claim passed, so the prize moved to the next player.');
  end loop;
  if exists (select 1 from public.bingo_winners where game_id = p_game_id and status = 'offered') then return; end if;

  loop
    select * into w from public.bingo_winners where game_id = p_game_id and status = 'waiting' order by place limit 1;
    exit when not found;
    select age_confirmed into v_age from public.profiles where id = w.user_id;
    if not coalesce(v_age, false) then
      update public.bingo_winners set status = 'skipped', skip_reason = 'age not confirmed' where id = w.id;
      insert into public.notifications (user_id, title, body) values (w.user_id, 'BINGO — but we could not award the prize',
        'Prize winners must confirm they are 18 or older in Account settings.');
    elsif exists (select 1 from public.games where winner_user_id = w.user_id and winner_found_at > now() - interval '90 days') then
      update public.bingo_winners set status = 'skipped', skip_reason = 'won in last 90 days' where id = w.id;
      insert into public.notifications (user_id, title, body) values (w.user_id, 'BINGO!',
        'Nice game! Prizes are limited to one per person every 90 days, so this one goes to the next player.');
    else
      update public.bingo_winners set status = 'offered', offered_at = now(),
        claim_deadline = now() + make_interval(mins => v_game.claim_minutes) where id = w.id;
      insert into public.notifications (user_id, title, body) values (w.user_id, 'BINGO! You won — claim it now',
        'Open Games and tap Claim within ' || v_game.claim_minutes || ' minutes to get: ' || coalesce(v_game.prize_title, 'Booth Bingo prize'));
      exit;
    end if;
  end loop;
end $$;

create or replace function app.bingo_tick() returns void
language plpgsql security definer set search_path = '' as $$
declare g uuid;
begin
  for g in select distinct w.game_id from public.bingo_winners w
           where w.status in ('offered','waiting') loop
    perform app.bingo_advance(g);
  end loop;
end $$;

create or replace function app.bingo_claim(p_game_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_game public.games; w public.bingo_winners; v_serial text; v_name text;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  perform app.bingo_advance(p_game_id);
  select * into v_game from public.games where id = p_game_id for update;
  select * into w from public.bingo_winners where game_id = p_game_id and user_id = auth.uid();
  if not found then raise exception 'There is no Bingo prize waiting for you'; end if;
  if w.status = 'claimed' then return w.coupon_serial; end if;
  if w.status <> 'offered' then raise exception 'Your time to claim this prize has passed'; end if;
  select name into v_name from public.markets where id = v_game.market_id;
  v_serial := app.new_serial('BB');
  insert into public.coupons (serial, user_id, kind, title, value_text, market_id)
    values (v_serial, auth.uid(), 'prize', coalesce(v_game.prize_title, 'Booth Bingo prize'), 'Booth Bingo winner', v_game.market_id);
  update public.bingo_winners set status = 'claimed', claimed_at = now(), coupon_serial = v_serial where id = w.id;
  update public.games set winner_user_id = auth.uid(), winner_found_at = now(), status = 'completed' where id = p_game_id;
  insert into public.notifications (user_id, title, body) values (auth.uid(), 'Prize claimed!',
    'Your Booth Bingo prize is in your wallet. Serial ' || v_serial || '.');
  insert into public.notifications (user_id, title, body)
    select c.user_id, 'Booth Bingo is over', 'Someone won Booth Bingo at ' || coalesce(v_name, 'the Market') || '. Thanks for playing!'
    from public.bingo_cards c where c.game_id = p_game_id and c.user_id <> auth.uid();
  return v_serial;
end $$;

-- Everything the phone needs in one call: the game, the player's card, and where the prize stands.
create or replace function app.bingo_status(p_game_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_game public.games; c public.bingo_cards; w public.bingo_winners; v_squares jsonb; v_prize text;
begin
  perform app.bingo_advance(p_game_id);
  select * into v_game from public.games where id = p_game_id;
  if not found or v_game.game_type <> 'booth_bingo' then raise exception 'Game not found'; end if;
  v_prize := case
    when exists (select 1 from public.bingo_winners where game_id = p_game_id and status = 'claimed') then 'claimed'
    when exists (select 1 from public.bingo_winners where game_id = p_game_id and status = 'offered') then 'claim_pending'
    else 'open' end;
  if auth.uid() is not null then
    select * into c from public.bingo_cards where game_id = p_game_id and user_id = auth.uid();
    select * into w from public.bingo_winners where game_id = p_game_id and user_id = auth.uid();
  end if;
  if c.id is not null then
    select jsonb_agg(jsonb_build_object('i', t.i, 'free', t.sid is null, 'marked', c.marked[t.i],
             'storefront_id', t.sid, 'name', s.name, 'booth', s.booth_number) order by t.i)
      into v_squares
      from unnest(c.squares) with ordinality as t(sid, i)
      left join public.storefronts s on s.id = t.sid;
  end if;
  return jsonb_build_object(
    'game', jsonb_build_object('id', v_game.id, 'status', v_game.status, 'market_id', v_game.market_id,
      'pattern', v_game.pattern, 'prize', v_game.prize_title, 'window_start', v_game.window_start,
      'window_end', v_game.window_end, 'claim_minutes', v_game.claim_minutes, 'require_location', v_game.require_location),
    'prize_status', v_prize,
    'finishers', (select count(*) from public.bingo_winners where game_id = p_game_id),
    'players', (select count(*) from public.bingo_cards where game_id = p_game_id),
    'card', case when c.id is null then null else jsonb_build_object('size', c.size, 'completed_at', c.completed_at, 'squares', v_squares) end,
    'me', case when w.id is null then null else jsonb_build_object('place', w.place, 'status', w.status,
      'claim_deadline', w.claim_deadline, 'coupon_serial', w.coupon_serial, 'skip_reason', w.skip_reason) end,
    'now', now());
end $$;

-- ---------------------------------------------------------------- admin
create or replace function app.admin_create_bingo(p_market_id uuid, p_date date, p_start timestamptz, p_end timestamptz,
  p_prize text, p_pattern text, p_require_location boolean, p_claim_minutes integer) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform app.require_admin();
  if p_market_id is null then raise exception 'Choose a Market'; end if;
  insert into public.games (game_type, game_date, window_start, window_end, prize_title, require_location, market_id, pattern, claim_minutes)
    values ('booth_bingo', p_date, p_start, p_end, p_prize, coalesce(p_require_location, true), p_market_id,
            coalesce(p_pattern, 'line'), coalesce(p_claim_minutes, 15)) returning id into v_id;
  perform app.log('game_create', 'booth bingo', jsonb_build_object('game_id', v_id, 'market_id', p_market_id));
  return v_id;
end $$;

create or replace function app.admin_bingo_queue(p_game_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  perform app.bingo_advance(p_game_id);
  return coalesce((select jsonb_agg(jsonb_build_object('place', w.place, 'name', trim(coalesce(p.first_name,'') || ' ' || coalesce(left(p.last_name,1),''))),
      'status', w.status, 'finished_at', w.finished_at, 'claim_deadline', w.claim_deadline, 'skip_reason', w.skip_reason,
      'coupon_serial', w.coupon_serial) order by w.place)
    from public.bingo_winners w join public.profiles p on p.id = w.user_id where w.game_id = p_game_id), '[]'::jsonb);
end $$;

-- End the current claimer's window now and offer the prize to the next finisher.
create or replace function app.admin_bingo_skip(p_game_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  update public.bingo_winners set claim_deadline = now() where game_id = p_game_id and status = 'offered';
  perform app.bingo_advance(p_game_id);
  perform app.log('bingo_skip', p_reason, jsonb_build_object('game_id', p_game_id));
end $$;

-- ---------------------------------------------------------------- scanning now also marks Bingo cards
create or replace function app.scan_code(p_code text, p_lat double precision, p_lng double precision) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_target jsonb; v_game public.games; v_secret uuid; v_market public.markets; v_sf public.storefronts;
        v_profile public.profiles; v_serial text; v_result text := 'scanned';
        v_bg public.games; v_card public.bingo_cards; v_idx integer; v_bingo text; v_place integer;
begin
  v_target := app.resolve_code(p_code);
  if v_target is null then raise exception 'Unknown QR code'; end if;
  if auth.uid() is null then return v_target || jsonb_build_object('game', 'sign_in_to_play'); end if;

  select * into v_market from public.markets where id = (v_target->>'market_id')::uuid;
  if v_target->>'kind' = 'storefront' then
    select * into v_sf from public.storefronts where id = (v_target->>'storefront_id')::uuid;
  end if;

  -- Treasure Hunt
  select * into v_game from public.games
    where status = 'live' and game_type = 'treasure_hunt' and now() between window_start and window_end
      and winner_user_id is null
    order by window_start limit 1;

  if found and v_sf.id is not null then
    select winning_storefront_id into v_secret from app.game_secrets where game_id = v_game.id;
    select * into v_profile from public.profiles where id = auth.uid();
    if v_secret = v_sf.id then
      if v_game.require_location and (p_lat is null or app.km(p_lat, p_lng, v_market.lat, v_market.lng) > 0.8) then
        v_result := 'winner_needs_location';
      elsif not v_profile.age_confirmed then
        v_result := 'winner_needs_age';
      elsif exists (select 1 from public.games where winner_user_id = auth.uid() and winner_found_at > now() - interval '90 days') then
        v_result := 'already_won_recently';
      else
        update public.games set winner_user_id = auth.uid(), winner_storefront_id = v_sf.id, winner_found_at = now(),
               status = 'completed' where id = v_game.id;
        v_serial := app.new_serial('TH');
        insert into public.coupons (serial, user_id, kind, title, value_text, market_id, storefront_id)
          values (v_serial, auth.uid(), 'prize', coalesce(v_game.prize_title, 'Treasure Hunt prize'),
                  'Treasure Hunt winner', v_market.id, null);
        insert into public.notifications (user_id, title, body)
          select o.user_id, 'Treasure found!',
                 'A winner just scanned at ' || v_market.name || ', Booth ' || coalesce(v_sf.booth_number, '?') || '!'
          from public.optins o where o.target_type = 'company';
        insert into public.notifications (user_id, title, body)
          values (auth.uid(), 'You found the treasure!', 'Your prize is in your wallet: ' || coalesce(v_game.prize_title, 'Treasure Hunt prize'));
        v_result := 'winner';
      end if;
    else
      v_result := 'not_this_one';
    end if;
  end if;

  insert into public.game_scans (game_id, user_id, market_id, storefront_id, result)
    values (v_game.id, auth.uid(), v_market.id, v_sf.id, v_result);

  -- Booth Bingo at this Market
  if v_sf.id is not null then
    select * into v_bg from public.games
      where game_type = 'booth_bingo' and status = 'live' and market_id = v_market.id
        and now() between window_start and window_end
      order by window_start limit 1;
    if found then
      perform app.bingo_join(v_bg.id);
      select * into v_card from public.bingo_cards where game_id = v_bg.id and user_id = auth.uid() for update;
      v_idx := array_position(v_card.squares, v_sf.id);
      if v_bg.require_location and (p_lat is null or app.km(p_lat, p_lng, v_market.lat, v_market.lng) > 0.8) then
        v_bingo := 'needs_location';
      elsif v_idx is null then
        v_bingo := 'not_on_card';
      elsif v_card.marked[v_idx] then
        v_bingo := 'already_marked';
      else
        v_card.marked[v_idx] := true;
        update public.bingo_cards set marked = v_card.marked where id = v_card.id;
        v_bingo := 'marked';
        if v_card.completed_at is null and app.bingo_is_complete(v_card.marked, v_card.size, v_bg.pattern) then
          update public.bingo_cards set completed_at = now() where id = v_card.id;
          select coalesce(max(place), 0) + 1 into v_place from public.bingo_winners where game_id = v_bg.id;
          insert into public.bingo_winners (game_id, user_id, place) values (v_bg.id, auth.uid(), v_place);
          perform app.bingo_advance(v_bg.id);
          v_bingo := 'bingo';
        end if;
      end if;
      insert into public.game_scans (game_id, user_id, market_id, storefront_id, result)
        values (v_bg.id, auth.uid(), v_market.id, v_sf.id, 'bingo_' || v_bingo);
    end if;
  end if;

  return v_target || jsonb_build_object('game', v_result, 'coupon_serial', v_serial, 'bingo', v_bingo, 'bingo_game_id', v_bg.id);
end $$;

-- ---------------------------------------------------------------- grants and wrappers
revoke all on function app.bingo_is_complete(boolean[], integer, text), app.bingo_join(uuid), app.bingo_advance(uuid),
  app.bingo_tick(), app.bingo_claim(uuid), app.bingo_status(uuid), app.admin_create_bingo(uuid, date, timestamptz, timestamptz, text, text, boolean, integer),
  app.admin_bingo_queue(uuid), app.admin_bingo_skip(uuid, text) from public, anon, authenticated;
grant execute on function app.bingo_status(uuid) to anon, authenticated;
grant execute on function app.bingo_join(uuid), app.bingo_claim(uuid),
  app.admin_create_bingo(uuid, date, timestamptz, timestamptz, text, text, boolean, integer),
  app.admin_bingo_queue(uuid), app.admin_bingo_skip(uuid, text) to authenticated;

create function public.bingo_status(p_game_id uuid) returns jsonb language sql security invoker set search_path = '' as $$ select app.bingo_status(p_game_id) $$;
create function public.bingo_join(p_game_id uuid) returns uuid language sql security invoker set search_path = '' as $$ select app.bingo_join(p_game_id) $$;
create function public.bingo_claim(p_game_id uuid) returns text language sql security invoker set search_path = '' as $$ select app.bingo_claim(p_game_id) $$;
create function public.admin_create_bingo(p_market_id uuid, p_date date, p_start timestamptz, p_end timestamptz, p_prize text,
  p_pattern text, p_require_location boolean, p_claim_minutes integer) returns uuid language sql security invoker set search_path = '' as $$
  select app.admin_create_bingo(p_market_id, p_date, p_start, p_end, p_prize, p_pattern, p_require_location, p_claim_minutes) $$;
create function public.admin_bingo_queue(p_game_id uuid) returns jsonb language sql security invoker set search_path = '' as $$ select app.admin_bingo_queue(p_game_id) $$;
create function public.admin_bingo_skip(p_game_id uuid, p_reason text) returns void language sql security invoker set search_path = '' as $$ select app.admin_bingo_skip(p_game_id, p_reason) $$;

revoke execute on function public.bingo_status(uuid), public.bingo_join(uuid), public.bingo_claim(uuid),
  public.admin_create_bingo(uuid, date, timestamptz, timestamptz, text, text, boolean, integer),
  public.admin_bingo_queue(uuid), public.admin_bingo_skip(uuid, text) from public, anon, authenticated;
grant execute on function public.bingo_status(uuid) to anon, authenticated;
grant execute on function public.bingo_join(uuid), public.bingo_claim(uuid),
  public.admin_create_bingo(uuid, date, timestamptz, timestamptz, text, text, boolean, integer),
  public.admin_bingo_queue(uuid), public.admin_bingo_skip(uuid, text) to authenticated;

-- ---------------------------------------------------------------- the 15-minute timer runs every minute
create extension if not exists pg_cron;
select cron.schedule('bingo-claim-timer', '* * * * *', $$select app.bingo_tick()$$);
