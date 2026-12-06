-- Separate staff logins for Market clerks. The owner adds a clerk by email; when that person signs in to
-- Treasure Route with the same (confirmed) email, they can redeem coupons for that Market without the shared PIN.
-- Each redemption records who did it. The shared PIN keeps working as a fallback.

create table public.market_staff (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets(id) on delete cascade,
  email text not null check (email = lower(trim(email)) and email like '%_@_%'),
  name text check (char_length(name) <= 80),
  user_id uuid references public.profiles(id) on delete set null,
  added_by uuid references public.profiles(id) on delete set null,
  added_at timestamptz not null default now(),
  last_used_at timestamptz,
  unique (market_id, email)
);
create index market_staff_email on public.market_staff (email);
alter table public.market_staff enable row level security;
create policy "owners see their staff; staff see their own rows" on public.market_staff for select to authenticated
  using (app.owns_market(market_id) or app.is_admin() or email = lower((select auth.jwt() ->> 'email')));

alter table public.coupons add column if not exists redeemed_by uuid references public.profiles(id) on delete set null;
alter table public.coupons add column if not exists redeemed_market_id uuid references public.markets(id) on delete set null;

-- True when the signed-in person owns the Market or is on its staff list.
create or replace function app.can_redeem_for(p_market_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.owns_market(p_market_id) or exists (
    select 1 from public.market_staff s
    where s.market_id = p_market_id and s.email = lower(auth.jwt() ->> 'email')
      and coalesce((auth.jwt() ->> 'email_verified')::boolean, (select u.email_confirmed_at is not null from auth.users u where u.id = auth.uid()), false))
$$;

create or replace function app.owner_add_staff(p_market_id uuid, p_email text, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_email text := lower(trim(p_email));
begin
  if not app.owns_market(p_market_id) then raise exception 'Only the Market owner can add staff'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email address'; end if;
  if (select count(*) from public.market_staff where market_id = p_market_id) >= 25 then raise exception 'A Market can have up to 25 staff logins'; end if;
  insert into public.market_staff (market_id, email, name, added_by) values (p_market_id, v_email, nullif(trim(p_name), ''), auth.uid())
    on conflict (market_id, email) do update set name = coalesce(excluded.name, public.market_staff.name)
    returning id into v_id;
  perform app.log('staff_add', null, jsonb_build_object('market_id', p_market_id, 'email', v_email));
  return v_id;
end $$;

create or replace function app.owner_remove_staff(p_staff_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_row public.market_staff;
begin
  select * into v_row from public.market_staff where id = p_staff_id;
  if not found or not app.owns_market(v_row.market_id) then raise exception 'Staff login not found'; end if;
  delete from public.market_staff where id = p_staff_id;
  perform app.log('staff_remove', null, jsonb_build_object('market_id', v_row.market_id, 'email', v_row.email));
end $$;

-- Markets the signed-in person can redeem for (as owner or staff).
create or replace function app.my_redeem_markets() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'city', m.city) order by m.name), '[]'::jsonb)
  from public.markets m where m.status = 'approved' and app.can_redeem_for(m.id)
$$;

-- Redeem without a PIN, as a signed-in owner or staff member. Records who redeemed it.
create or replace function app.staff_redeem_coupon(p_serial text, p_market_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_c public.coupons;
begin
  if auth.uid() is null then raise exception 'Please sign in'; end if;
  if not app.can_redeem_for(p_market_id) then raise exception 'You are not on the staff list for this Market'; end if;
  select * into v_c from public.coupons where serial = upper(trim(p_serial)) for update;
  if not found then raise exception 'Coupon not found'; end if;
  if v_c.status = 'redeemed' then raise exception 'Already used on %', to_char(v_c.redeemed_at, 'Mon DD, YYYY'); end if;
  if v_c.status = 'expired' or (v_c.expires_at is not null and v_c.expires_at < now()) then raise exception 'This coupon has expired'; end if;
  if v_c.market_id is not null and v_c.market_id <> p_market_id then raise exception 'This coupon is honored at a different Market'; end if;
  update public.coupons set status = 'redeemed', redeemed_at = now(), redeemed_by = auth.uid(), redeemed_market_id = p_market_id where id = v_c.id;
  update public.market_staff set user_id = auth.uid(), last_used_at = now()
    where market_id = p_market_id and email = lower(auth.jwt() ->> 'email');
  return jsonb_build_object('ok', true, 'title', v_c.title, 'percent_off', v_c.percent_off);
end $$;

-- The PIN path now also records the Market it was redeemed at.
create or replace function app.redeem_coupon(p_serial text, p_market_id uuid, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_c public.coupons; v_hash text;
begin
  select staff_pin_hash into v_hash from app.market_secrets where market_id = p_market_id;
  if v_hash is null or v_hash <> extensions.crypt(p_pin, v_hash) then raise exception 'Wrong staff PIN for this Market'; end if;
  select * into v_c from public.coupons where serial = upper(trim(p_serial)) for update;
  if not found then raise exception 'Coupon not found'; end if;
  if v_c.status = 'redeemed' then raise exception 'Already used on %', to_char(v_c.redeemed_at, 'Mon DD, YYYY'); end if;
  if v_c.status = 'expired' or (v_c.expires_at is not null and v_c.expires_at < now()) then raise exception 'This coupon has expired'; end if;
  if v_c.market_id is not null and v_c.market_id <> p_market_id then raise exception 'This coupon is honored at a different Market'; end if;
  update public.coupons set status = 'redeemed', redeemed_at = now(), redeemed_market_id = p_market_id,
    redeemed_by = auth.uid() where id = v_c.id;
  return jsonb_build_object('ok', true, 'title', v_c.title, 'percent_off', v_c.percent_off);
end $$;

revoke execute on function app.can_redeem_for(uuid), app.owner_add_staff(uuid, text, text), app.owner_remove_staff(uuid),
  app.my_redeem_markets(), app.staff_redeem_coupon(text, uuid) from public, anon;
grant execute on function app.can_redeem_for(uuid), app.owner_add_staff(uuid, text, text), app.owner_remove_staff(uuid),
  app.my_redeem_markets(), app.staff_redeem_coupon(text, uuid) to authenticated;

create function public.owner_add_staff(p_market_id uuid, p_email text, p_name text default null) returns uuid
  language sql security invoker set search_path = '' as $$ select app.owner_add_staff(p_market_id, p_email, p_name) $$;
create function public.owner_remove_staff(p_staff_id uuid) returns void
  language sql security invoker set search_path = '' as $$ select app.owner_remove_staff(p_staff_id) $$;
create function public.my_redeem_markets() returns jsonb
  language sql security invoker set search_path = '' as $$ select app.my_redeem_markets() $$;
create function public.staff_redeem_coupon(p_serial text, p_market_id uuid) returns jsonb
  language sql security invoker set search_path = '' as $$ select app.staff_redeem_coupon(p_serial, p_market_id) $$;
revoke execute on function public.owner_add_staff(uuid, text, text), public.owner_remove_staff(uuid), public.my_redeem_markets(),
  public.staff_redeem_coupon(text, uuid) from public, anon, authenticated;
grant execute on function public.owner_add_staff(uuid, text, text), public.owner_remove_staff(uuid), public.my_redeem_markets(),
  public.staff_redeem_coupon(text, uuid) to authenticated;
grant select on public.market_staff to authenticated;
revoke all on public.market_staff from anon;
