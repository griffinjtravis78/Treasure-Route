-- All game prizes come from Stops Along the Way (signed agreement + digital permission), never from Markets.

alter table public.games add column prize_stop_id uuid references public.stops(id);

-- A game cannot go live without a Stops prize.
create or replace function app.games_require_stop_prize() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'live' and new.prize_stop_id is null and (tg_op = 'INSERT' or old.status is distinct from 'live') then
    raise exception 'Choose a Stops Along the Way prize before this game goes live';
  end if;
  return new;
end $$;
create trigger games_require_stop_prize before insert or update of status on public.games
  for each row execute function app.games_require_stop_prize();

-- Issue the winner's certificate from the game's Stop: honored at the Stop, valid for the Stop's guaranteed months.
create or replace function app.issue_game_prize(p_game_id uuid, p_user uuid, p_prefix text, p_value_text text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_game public.games; v_stop public.stops; v_serial text;
begin
  select * into v_game from public.games where id = p_game_id;
  select * into v_stop from public.stops where id = v_game.prize_stop_id;
  if v_stop.id is null then raise exception 'This game has no Stops Along the Way prize'; end if;
  v_serial := app.new_serial(p_prefix);
  insert into public.coupons (serial, user_id, kind, title, value_text, stop_id, expires_at)
    values (v_serial, p_user, 'prize', coalesce(v_game.prize_title, v_stop.certificate_value || ' from ' || v_stop.name),
            p_value_text, v_stop.id, now() + make_interval(months => coalesce(v_stop.honor_months, 12)));
  return v_serial;
end $$;
revoke all on function app.issue_game_prize(uuid, uuid, text, text) from public, anon, authenticated;

-- Admin picks the Stop that donates a game's prize.
create or replace function app.admin_set_game_prize(p_game_id uuid, p_stop_id uuid, p_title text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_stop public.stops;
begin
  perform app.require_admin();
  select * into v_stop from public.stops where id = p_stop_id;
  if not found or not v_stop.active then raise exception 'Stop not found'; end if;
  if v_stop.agreement_signed_at is null then raise exception '% has not signed the gift agreement', v_stop.name; end if;
  if not v_stop.digital_ok then raise exception '% has not allowed digital gifts, so its gift cannot be awarded in the app', v_stop.name; end if;
  update public.games set prize_stop_id = p_stop_id,
      prize_title = coalesce(nullif(trim(p_title), ''), v_stop.certificate_value || ' from ' || v_stop.name)
    where id = p_game_id;
  perform app.log('game_prize', null, jsonb_build_object('game_id', p_game_id, 'stop_id', p_stop_id));
end $$;
revoke all on function app.admin_set_game_prize(uuid, uuid, text) from public, anon, authenticated;
grant execute on function app.admin_set_game_prize(uuid, uuid, text) to authenticated;
create function public.admin_set_game_prize(p_game_id uuid, p_stop_id uuid, p_title text default null) returns void
language sql security invoker set search_path = '' as $$ select app.admin_set_game_prize(p_game_id, p_stop_id, p_title) $$;
revoke execute on function public.admin_set_game_prize(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.admin_set_game_prize(uuid, uuid, text) to authenticated;

-- Bingo claims now issue the Stop's certificate.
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
  v_serial := app.issue_game_prize(p_game_id, auth.uid(), 'BB', 'Booth Bingo winner');
  update public.bingo_winners set status = 'claimed', claimed_at = now(), coupon_serial = v_serial where id = w.id;
  update public.games set winner_user_id = auth.uid(), winner_found_at = now(), status = 'completed' where id = p_game_id;
  insert into public.notifications (user_id, title, body) values (auth.uid(), 'Prize claimed!',
    'Your Booth Bingo prize is in your wallet. Serial ' || v_serial || '. Before you buy, confirm with the business that it is still valid.');
  insert into public.notifications (user_id, title, body)
    select c.user_id, 'Booth Bingo is over', 'Someone won Booth Bingo at ' || coalesce(v_name, 'the Market') || '. Thanks for playing!'
    from public.bingo_cards c where c.game_id = p_game_id and c.user_id <> auth.uid();
  return v_serial;
end $$;

-- The Treasure Hunt winner gets the Stop's certificate too.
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
        v_serial := app.issue_game_prize(v_game.id, auth.uid(), 'TH', 'Treasure Hunt winner');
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


-- Demo: two Stops sign agreements and fund the two live demo games.
insert into public.stop_agreements (stop_id, agreement_version, signer_name, signer_title, authorized, guarantee_accepted, digital_ok,
    certificate_value, certificates_per_period, period, honor_months)
  values ('b787fc78-5978-423d-b264-07d738ebe961', '2026-12-v1', 'Demo Owner', 'Owner', true, true, true, '$25 gift card', 1, 'monthly', 12),
         ('8fb4ff18-235f-4728-a657-46192d0b80fd', '2026-12-v1', 'Demo Owner', 'Owner', true, true, true, '$20 gift certificate', 1, 'monthly', 12);
update public.stops set agreement_signed_at = now(), digital_ok = true, honor_months = 12, certificate_value = '$25 gift card'
  where id = 'b787fc78-5978-423d-b264-07d738ebe961';
update public.stops set agreement_signed_at = now(), digital_ok = true, honor_months = 12, certificate_value = '$20 gift certificate', certificate_terms = 'Dine-in only'
  where id = '8fb4ff18-235f-4728-a657-46192d0b80fd';
update public.games set prize_stop_id = 'b787fc78-5978-423d-b264-07d738ebe961', prize_title = '$25 gift card from Mother Road Coffee Co.'
  where id = 'd0000000-0000-4000-8000-000000000001';
update public.games set prize_stop_id = '8fb4ff18-235f-4728-a657-46192d0b80fd', prize_title = '$20 gift certificate from Spring River Diner'
  where game_type = 'booth_bingo' and market_id = 'b0000000-0000-4000-8000-000000000001';
