-- Markets schedule and run their own Booth Bingo. Treasure Route still supplies the prize from the
-- prize bank, and the existing trigger keeps a game from going live until a gift is assigned.

alter table public.games add column if not exists scheduled_by uuid references public.profiles(id) on delete set null;
alter table public.games add column if not exists owner_note text check (char_length(owner_note) <= 300);

create or replace function app.owner_schedule_bingo(p_market_id uuid, p_start timestamptz, p_end timestamptz,
  p_pattern text, p_claim_minutes integer, p_require_location boolean, p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_market public.markets; v_id uuid;
begin
  select * into v_market from public.markets where id = p_market_id;
  if not found or v_market.owner_id is distinct from auth.uid() then raise exception 'Only the Market owner can schedule games here'; end if;
  if v_market.status <> 'approved' then raise exception 'Your Market must be approved before you can schedule games'; end if;
  if v_market.subscription_status in ('past_due','lapsed','canceled') then raise exception 'Bring your subscription up to date to schedule games'; end if;
  if p_start is null or p_end is null or p_end <= p_start then raise exception 'The game must end after it starts'; end if;
  if p_start < now() + interval '2 days' then raise exception 'Schedule games at least 2 days ahead so Treasure Route can assign a prize'; end if;
  if p_start > now() + interval '90 days' then raise exception 'Schedule games no more than 90 days ahead'; end if;
  if p_end - p_start > interval '12 hours' then raise exception 'A game can run for up to 12 hours'; end if;
  if coalesce(p_pattern, 'line') not in ('line','four_corners','x','blackout') then raise exception 'Choose a pattern'; end if;
  if coalesce(p_claim_minutes, 15) not between 5 and 60 then raise exception 'Claim time must be 5 to 60 minutes'; end if;
  if (select count(*) from public.storefronts s where s.market_id = p_market_id and s.status = 'active') < 8 then
    raise exception 'Booth Bingo needs at least 8 active Storefronts at your Market';
  end if;
  if exists (select 1 from public.games g where g.market_id = p_market_id and g.game_type = 'booth_bingo'
             and g.status in ('scheduled','live','paused') and tstzrange(g.window_start, g.window_end) && tstzrange(p_start, p_end)) then
    raise exception 'You already have a game scheduled at that time';
  end if;
  insert into public.games (game_type, game_date, window_start, window_end, prize_title, require_location, market_id,
                            pattern, claim_minutes, scheduled_by, owner_note)
    values ('booth_bingo', (p_start at time zone 'America/Chicago')::date, p_start, p_end, 'Prize to be announced',
            coalesce(p_require_location, true), p_market_id, coalesce(p_pattern, 'line'), coalesce(p_claim_minutes, 15),
            auth.uid(), nullif(trim(p_note), ''))
    returning id into v_id;
  perform app.log('owner_bingo_scheduled', null, jsonb_build_object('game_id', v_id, 'market_id', p_market_id));
  return v_id;
end $$;

-- Owner controls for their own Market's Booth Bingo: go live (needs an assigned prize), pause, resume, end, cancel.
create or replace function app.owner_bingo_action(p_game_id uuid, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_game public.games;
begin
  select * into v_game from public.games where id = p_game_id for update;
  if not found or v_game.game_type <> 'booth_bingo' or not app.owns_market(v_game.market_id) then raise exception 'Game not found'; end if;
  case p_action
    when 'go_live' then
      if v_game.status <> 'scheduled' then raise exception 'Only a scheduled game can go live'; end if;
      if now() < v_game.window_start - interval '30 minutes' or now() > v_game.window_end then
        raise exception 'You can start the game from 30 minutes before its start time until it ends';
      end if;
      if v_game.prize_gift_id is null then raise exception 'Treasure Route has not assigned a prize yet. Contact us through Help.'; end if;
      update public.games set status = 'live' where id = p_game_id;
    when 'pause'  then if v_game.status <> 'live' then raise exception 'The game is not live'; end if;
                       update public.games set status = 'paused' where id = p_game_id;
    when 'resume' then if v_game.status <> 'paused' then raise exception 'The game is not paused'; end if;
                       update public.games set status = 'live' where id = p_game_id;
    when 'end'    then if v_game.status not in ('live','paused') then raise exception 'The game is not running'; end if;
                       update public.games set status = 'completed' where id = p_game_id;
    when 'cancel' then if v_game.status <> 'scheduled' then raise exception 'Only a game that has not started can be cancelled'; end if;
                       update public.games set status = 'cancelled' where id = p_game_id;
    else raise exception 'Unknown action';
  end case;
  perform app.log('owner_bingo_' || p_action, null, jsonb_build_object('game_id', p_game_id));
end $$;

grant execute on function app.owner_schedule_bingo(uuid, timestamptz, timestamptz, text, integer, boolean, text),
  app.owner_bingo_action(uuid, text) to authenticated;

create function public.owner_schedule_bingo(p_market_id uuid, p_start timestamptz, p_end timestamptz, p_pattern text default 'line',
  p_claim_minutes integer default 15, p_require_location boolean default true, p_note text default null) returns uuid
  language sql security invoker set search_path = '' as $$ select app.owner_schedule_bingo(p_market_id, p_start, p_end, p_pattern, p_claim_minutes, p_require_location, p_note) $$;
create function public.owner_bingo_action(p_game_id uuid, p_action text) returns void
  language sql security invoker set search_path = '' as $$ select app.owner_bingo_action(p_game_id, p_action) $$;
revoke execute on function public.owner_schedule_bingo(uuid, timestamptz, timestamptz, text, integer, boolean, text),
  public.owner_bingo_action(uuid, text) from public, anon, authenticated;
grant execute on function public.owner_schedule_bingo(uuid, timestamptz, timestamptz, text, integer, boolean, text),
  public.owner_bingo_action(uuid, text) to authenticated;
revoke execute on function app.owner_schedule_bingo(uuid, timestamptz, timestamptz, text, integer, boolean, text),
  app.owner_bingo_action(uuid, text) from public, anon;
