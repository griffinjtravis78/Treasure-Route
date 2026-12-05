-- Prize bank: gift certificates pre-authorized by Stops Along the Way, assigned to games, tracked until awarded.
-- Admin team: admins can grant admin access to another account by email (for Travis and Jesse).

create table public.prize_bank (
  id uuid primary key default gen_random_uuid(),
  stop_id uuid not null references public.stops(id),
  title text not null,                        -- e.g. "$20 gift certificate from Spring River Diner"
  status text not null default 'available' check (status in ('available','reserved','awarded','withdrawn')),
  game_id uuid references public.games(id) on delete set null,
  coupon_serial text,
  awarded_to uuid references public.profiles(id),
  notes text,
  added_by uuid references public.profiles(id),
  added_at timestamptz not null default now(),
  awarded_at timestamptz
);
alter table public.prize_bank enable row level security;
create policy "admins read prize bank" on public.prize_bank for select to authenticated using ((select app.is_admin()));
grant select on public.prize_bank to authenticated;
create index prize_bank_status on public.prize_bank (status, stop_id);

alter table public.games add column prize_gift_id uuid references public.prize_bank(id);

-- Going live now needs a gift from the bank (replaces the Stop-only check).
create or replace function app.games_require_stop_prize() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'live' and new.prize_gift_id is null and (tg_op = 'INSERT' or old.status is distinct from 'live') then
    raise exception 'Assign a gift from the prize bank before this game goes live';
  end if;
  if tg_op = 'UPDATE' and new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    update public.prize_bank set status = 'available', game_id = null where game_id = new.id and status = 'reserved';
    new.prize_gift_id := null;
  end if;
  return new;
end $$;

drop function if exists public.admin_set_game_prize(uuid, uuid, text);
drop function if exists app.admin_set_game_prize(uuid, uuid, text);

create or replace function app.admin_add_gifts(p_stop_id uuid, p_title text, p_quantity integer, p_notes text) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_stop public.stops;
begin
  perform app.require_admin();
  select * into v_stop from public.stops where id = p_stop_id;
  if not found or not v_stop.active then raise exception 'Stop not found'; end if;
  if v_stop.agreement_signed_at is null then raise exception '% has not signed the gift agreement', v_stop.name; end if;
  if not v_stop.digital_ok then raise exception '% has not allowed digital gifts', v_stop.name; end if;
  if coalesce(p_quantity, 0) not between 1 and 50 then raise exception 'Add between 1 and 50 gifts at a time'; end if;
  insert into public.prize_bank (stop_id, title, notes, added_by)
    select p_stop_id, coalesce(nullif(trim(p_title), ''), coalesce(v_stop.certificate_value, 'Gift certificate') || ' from ' || v_stop.name),
           p_notes, auth.uid()
    from generate_series(1, p_quantity);
  perform app.log('prize_bank_add', p_notes, jsonb_build_object('stop_id', p_stop_id, 'quantity', p_quantity));
  return p_quantity;
end $$;

create or replace function app.admin_assign_gift(p_game_id uuid, p_gift_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_gift public.prize_bank; v_game public.games;
begin
  perform app.require_admin();
  select * into v_game from public.games where id = p_game_id for update;
  if not found then raise exception 'Game not found'; end if;
  if v_game.status in ('completed','cancelled') then raise exception 'This game is already over'; end if;
  select * into v_gift from public.prize_bank where id = p_gift_id for update;
  if not found then raise exception 'Gift not found'; end if;
  if v_gift.status <> 'available' and v_gift.game_id is distinct from p_game_id then raise exception 'That gift is not available'; end if;
  update public.prize_bank set status = 'available', game_id = null where game_id = p_game_id and status = 'reserved' and id <> p_gift_id;
  update public.prize_bank set status = 'reserved', game_id = p_game_id where id = p_gift_id;
  update public.games set prize_gift_id = p_gift_id, prize_stop_id = v_gift.stop_id, prize_title = v_gift.title where id = p_game_id;
  perform app.log('game_prize', null, jsonb_build_object('game_id', p_game_id, 'gift_id', p_gift_id));
end $$;

create or replace function app.admin_withdraw_gift(p_gift_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  if exists (select 1 from public.prize_bank where id = p_gift_id and status in ('reserved','awarded')) then
    raise exception 'That gift is assigned to a game or already awarded';
  end if;
  update public.prize_bank set status = 'withdrawn', notes = coalesce(p_reason, notes) where id = p_gift_id;
  perform app.log('prize_bank_withdraw', p_reason, jsonb_build_object('gift_id', p_gift_id));
end $$;

-- Award: the winner's wallet certificate comes from the game's bank gift.
create or replace function app.issue_game_prize(p_game_id uuid, p_user uuid, p_prefix text, p_value_text text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_game public.games; v_gift public.prize_bank; v_stop public.stops; v_serial text;
begin
  select * into v_game from public.games where id = p_game_id;
  select * into v_gift from public.prize_bank where id = v_game.prize_gift_id for update;
  if v_gift.id is null then raise exception 'This game has no gift from the prize bank'; end if;
  select * into v_stop from public.stops where id = v_gift.stop_id;
  v_serial := app.new_serial(p_prefix);
  insert into public.coupons (serial, user_id, kind, title, value_text, stop_id, expires_at)
    values (v_serial, p_user, 'prize', v_gift.title, p_value_text, v_stop.id,
            now() + make_interval(months => coalesce(v_stop.honor_months, 12)));
  update public.prize_bank set status = 'awarded', coupon_serial = v_serial, awarded_to = p_user, awarded_at = now() where id = v_gift.id;
  return v_serial;
end $$;

-- Admin team.
create or replace function app.admin_set_admin(p_email text, p_make_admin boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform app.require_admin();
  select id into v_id from auth.users where lower(email) = lower(trim(p_email));
  if v_id is null then raise exception 'No Treasure Route account uses that email yet. Ask them to sign up first.'; end if;
  if not p_make_admin and v_id = auth.uid() then raise exception 'You cannot remove your own admin access'; end if;
  update public.profiles set is_admin = p_make_admin where id = v_id;
  perform app.log(case when p_make_admin then 'admin_grant' else 'admin_revoke' end, null, jsonb_build_object('user_id', v_id));
  return lower(trim(p_email));
end $$;

create or replace function app.admin_list_admins() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('email', u.email, 'name', trim(coalesce(p.first_name,'') || ' ' || coalesce(p.last_name,''))) order by u.email)
    from public.profiles p join auth.users u on u.id = p.id where p.is_admin), '[]'::jsonb);
end $$;

revoke all on function app.admin_add_gifts(uuid, text, integer, text), app.admin_assign_gift(uuid, uuid), app.admin_withdraw_gift(uuid, text),
  app.issue_game_prize(uuid, uuid, text, text), app.admin_set_admin(text, boolean), app.admin_list_admins() from public, anon, authenticated;
grant execute on function app.admin_add_gifts(uuid, text, integer, text), app.admin_assign_gift(uuid, uuid), app.admin_withdraw_gift(uuid, text),
  app.admin_set_admin(text, boolean), app.admin_list_admins() to authenticated;

create function public.admin_add_gifts(p_stop_id uuid, p_title text, p_quantity integer, p_notes text default null) returns integer
  language sql security invoker set search_path = '' as $$ select app.admin_add_gifts(p_stop_id, p_title, p_quantity, p_notes) $$;
create function public.admin_assign_gift(p_game_id uuid, p_gift_id uuid) returns void
  language sql security invoker set search_path = '' as $$ select app.admin_assign_gift(p_game_id, p_gift_id) $$;
create function public.admin_withdraw_gift(p_gift_id uuid, p_reason text default null) returns void
  language sql security invoker set search_path = '' as $$ select app.admin_withdraw_gift(p_gift_id, p_reason) $$;
create function public.admin_set_admin(p_email text, p_make_admin boolean) returns text
  language sql security invoker set search_path = '' as $$ select app.admin_set_admin(p_email, p_make_admin) $$;
create function public.admin_list_admins() returns jsonb
  language sql security invoker set search_path = '' as $$ select app.admin_list_admins() $$;
revoke execute on function public.admin_add_gifts(uuid, text, integer, text), public.admin_assign_gift(uuid, uuid), public.admin_withdraw_gift(uuid, text),
  public.admin_set_admin(text, boolean), public.admin_list_admins() from public, anon, authenticated;
grant execute on function public.admin_add_gifts(uuid, text, integer, text), public.admin_assign_gift(uuid, uuid), public.admin_withdraw_gift(uuid, text),
  public.admin_set_admin(text, boolean), public.admin_list_admins() to authenticated;

-- Demo: stock the bank and assign gifts to the two live demo games.
insert into public.prize_bank (stop_id, title, notes)
  select 'b787fc78-5978-423d-b264-07d738ebe961', '$25 gift card from Mother Road Coffee Co.', 'Demo pledge' from generate_series(1, 3);
insert into public.prize_bank (stop_id, title, notes)
  select '8fb4ff18-235f-4728-a657-46192d0b80fd', '$20 gift certificate from Spring River Diner', 'Demo pledge' from generate_series(1, 3);
with g as (select id from public.prize_bank where stop_id = 'b787fc78-5978-423d-b264-07d738ebe961' limit 1)
  update public.prize_bank set status = 'reserved', game_id = 'd0000000-0000-4000-8000-000000000001' where id = (select id from g);
update public.games set prize_gift_id = (select id from public.prize_bank where game_id = 'd0000000-0000-4000-8000-000000000001')
  where id = 'd0000000-0000-4000-8000-000000000001';
with g as (select id from public.prize_bank where stop_id = '8fb4ff18-235f-4728-a657-46192d0b80fd' limit 1),
     b as (select id from public.games where game_type = 'booth_bingo' and market_id = 'b0000000-0000-4000-8000-000000000001' and status = 'live' limit 1)
  update public.prize_bank set status = 'reserved', game_id = (select id from b) where id = (select id from g);
update public.games set prize_gift_id = (select id from public.prize_bank where game_id = public.games.id and status = 'reserved')
  where game_type = 'booth_bingo' and market_id = 'b0000000-0000-4000-8000-000000000001' and status = 'live';
