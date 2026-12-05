-- Market owners and that Market's own vendors can play Booth Bingo at their Market, but cannot win there.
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
    if exists (select 1 from public.markets where id = v_game.market_id and owner_id = w.user_id)
       or exists (select 1 from public.storefronts where market_id = v_game.market_id and owner_id = w.user_id and status = 'active') then
      update public.bingo_winners set status = 'skipped', skip_reason = 'Market owner or vendor at this Market' where id = w.id;
      insert into public.notifications (user_id, title, body) values (w.user_id, 'BINGO!',
        'Thanks for playing! Owners and vendors cannot win prizes at their own Market, so this one goes to the next player.');
    elsif not coalesce(v_age, false) then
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
revoke all on function app.bingo_advance(uuid) from public, anon, authenticated;
