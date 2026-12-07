-- Clerk sign-in on a shared register.
-- A register is a tablet or computer paired to one Market with a one-time code. The device signs in as an anonymous
-- Treasure Route account, so it never holds the owner's login. Clerks tap their name and enter a PIN; while unlocked,
-- the device has exactly that clerk's Team access (app.can and app.my_staff_id see the acting clerk). Locking returns
-- it to the name screen. Clerks can also clock in and out from the lock screen with their PIN.
-- Team members can now be PIN-only (no email), for staff who only ring sales.

-- ---------- team members: optional email, PIN ----------
alter table public.market_staff alter column email drop not null;
alter table public.market_staff
  add column if not exists pin_hash text,
  add column if not exists pin_set_at timestamptz,
  add column if not exists pin_fails integer not null default 0,
  add column if not exists pin_locked_until timestamptz;
alter table public.market_staff add constraint market_staff_needs_name_or_email check (email is not null or name is not null);
-- The PIN hash never leaves the database: reads get every column but that one.
revoke select on public.market_staff from anon, authenticated;
grant select (id, market_id, email, name, user_id, added_by, added_at, last_used_at, permissions, title, pin_set_at, pin_locked_until) on public.market_staff to authenticated;

-- ---------- registers ----------
create table public.vm_registers (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 40),
  user_id uuid unique references auth.users(id) on delete set null,      -- the paired device's anonymous account
  pair_code_hash text, pair_expires_at timestamptz,
  idle_minutes integer not null default 5 check (idle_minutes between 1 and 60),
  acting_staff_id uuid references public.market_staff(id) on delete set null,
  acting_since timestamptz, acting_until timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(), paired_at timestamptz, last_seen_at timestamptz
);
create index vm_registers_market_idx on public.vm_registers(market_id);
alter table public.vm_registers enable row level security;
create policy "owners and admins see registers" on public.vm_registers for select to authenticated
  using (app.owns_market(market_id) or app.is_admin());
revoke insert, update, delete on public.vm_registers from anon, authenticated;
revoke select on public.vm_registers from anon;
grant select (id, market_id, label, user_id, idle_minutes, acting_staff_id, acting_since, acting_until, created_at, paired_at, last_seen_at, pair_expires_at) on public.vm_registers to authenticated;

-- ---------- who is acting ----------
-- The clerk unlocked on this device right now (optionally only at one Market). Null on any other device.
create or replace function app.acting_staff(p_market_id uuid default null) returns uuid
language sql stable security definer set search_path = '' as $$
  select r.acting_staff_id from public.vm_registers r
  where r.user_id = auth.uid() and r.acting_until > now() and (p_market_id is null or r.market_id = p_market_id)
  limit 1
$$;

-- A signed-in team member by verified email, or the clerk unlocked on this register.
create or replace function app.my_staff_id(p_market_id uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(app.acting_staff(p_market_id), (
    select s.id from public.market_staff s
    where s.market_id = p_market_id and s.email is not null and s.email = lower(auth.jwt() ->> 'email')
      and coalesce((auth.jwt() ->> 'email_verified')::boolean, (select u.email_confirmed_at is not null from auth.users u where u.id = auth.uid()), false)))
$$;

create or replace function app.can(p_market_id uuid, p_module text, p_level text) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.module_on(p_module, p_market_id) and (
    app.is_admin() or app.owns_market(p_market_id) or exists (
      select 1 from public.market_staff s
      where s.id = app.my_staff_id(p_market_id) and app.level_rank(s.permissions ->> p_module) >= app.level_rank(p_level)))
$$;

-- my_market_access: an unlocked register shows the clerk's access; has_feature: a register counts as being at its Market;
-- clock_in: a register's anonymous account is never recorded as the team member's login.
do $$ declare d text; begin
  d := pg_get_functiondef('app.my_market_access'::regproc);
  if position($a$m.owner_id is distinct from auth.uid()$a$ in d) = 0 then raise exception 'Text not found in my_market_access'; end if;
  d := replace(d, $a$    where s.email = lower(auth.jwt() ->> 'email') and m.owner_id is distinct from auth.uid()$a$,
    $a$    where s.email is not null and s.email = lower(auth.jwt() ->> 'email') and m.owner_id is distinct from auth.uid()$a$);
  d := replace(d, $a$false)),
  mods as$a$, $a$false)
    union all
    select r.market_id, 'staff', s.permissions, s.title from public.vm_registers r join public.market_staff s on s.id = r.acting_staff_id
    where r.user_id = auth.uid() and r.acting_until > now()),
  mods as$a$);
  if position('vm_registers' in d) = 0 then raise exception 'my_market_access patch did not apply'; end if;
  execute d;

  d := pg_get_functiondef('app.has_feature'::regproc);
  if position($a$where ms.email = lower(auth.jwt() ->> 'email'))$a$ in d) = 0 then raise exception 'Text not found in has_feature'; end if;
  d := replace(d, $a$where ms.email = lower(auth.jwt() ->> 'email'))$a$,
    $a$where ms.email = lower(auth.jwt() ->> 'email'))
                                       or g.market_id in (select r.market_id from public.vm_registers r where r.user_id = auth.uid())$a$);
  execute d;

  d := pg_get_functiondef('app.clock_in'::regproc);
  if position('set user_id = auth.uid(), last_used_at = now() where id = v_staff' in d) = 0 then raise exception 'Text not found in clock_in'; end if;
  d := replace(d, 'set user_id = auth.uid(), last_used_at = now() where id = v_staff',
    'set user_id = case when app.acting_staff() is null then auth.uid() else user_id end, last_used_at = now() where id = v_staff');
  execute d;
end $$;

-- ---------- who rang it: the team member on each sale and payment ----------
alter table public.vm_sales add column if not exists staff_id uuid references public.market_staff(id) on delete set null;
alter table public.vm_quick_sales add column if not exists staff_id uuid references public.market_staff(id) on delete set null;
alter table public.vm_hold_payments add column if not exists staff_id uuid references public.market_staff(id) on delete set null;
alter table public.vm_gift_card_txns add column if not exists staff_id uuid references public.market_staff(id) on delete set null;
create or replace function app.stamp_staff() returns trigger language plpgsql security definer set search_path = '' as $$
begin new.staff_id := coalesce(new.staff_id, app.my_staff_id(new.market_id)); return new; end $$;
create trigger vm_sales_stamp_staff before insert on public.vm_sales for each row execute function app.stamp_staff();
create trigger vm_quick_sales_stamp_staff before insert on public.vm_quick_sales for each row execute function app.stamp_staff();
create trigger vm_hold_payments_stamp_staff before insert on public.vm_hold_payments for each row execute function app.stamp_staff();
create trigger vm_gift_card_txns_stamp_staff before insert on public.vm_gift_card_txns for each row execute function app.stamp_staff();

-- ---------- owner: team members ----------
create or replace function app.clean_perms(p jsonb) returns jsonb language plpgsql immutable set search_path = '' as $$
declare k text; v jsonb := '{}';
begin
  for k in select jsonb_object_keys(coalesce(p, '{}')) loop
    if k not in ('redeem','games','vendor_mgmt','inventory','checkout','floor_plan','holds','audits','staffing','rewards','gate','intake','pricing','facilities') then raise exception 'Unknown module %', k; end if;
    if coalesce(p ->> k, 'none') not in ('none','view','edit','manage') then raise exception 'Unknown level for %', k; end if;
    if p ->> k <> 'none' then v := v || jsonb_build_object(k, p ->> k); end if;
  end loop;
  return v;
end $$;

-- Add a PIN-only team member (no email): they sign in on a register with their PIN.
create or replace function app.owner_add_pin_member(p_market_id uuid, p_name text, p_title text, p_permissions jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_name text := nullif(left(trim(p_name), 80), '');
begin
  if not app.owns_market(p_market_id) and not app.is_admin() then raise exception 'Only the Market owner can manage the team'; end if;
  if v_name is null then raise exception 'Enter their name as it should show on the register'; end if;
  if exists (select 1 from public.market_staff where market_id = p_market_id and lower(name) = lower(v_name)) then raise exception 'Someone on your team already has that name. Add a last initial'; end if;
  if (select count(*) from public.market_staff where market_id = p_market_id) >= 25 then raise exception 'A Market can have up to 25 team members'; end if;
  insert into public.market_staff (market_id, email, name, title, permissions, added_by)
    values (p_market_id, null, v_name, nullif(left(trim(p_title), 40), ''), app.clean_perms(p_permissions), auth.uid()) returning id into v_id;
  perform app.log('team_member_saved', null, jsonb_build_object('market_id', p_market_id, 'name', v_name, 'pin_only', true));
  return v_id;
end $$;

-- Change any team member's name, title and access by id (works for email and PIN-only members).
create or replace function app.owner_update_member(p_member_id uuid, p_name text, p_title text, p_permissions jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.market_staff;
begin
  select * into s from public.market_staff where id = p_member_id;
  if not found or not (app.owns_market(s.market_id) or app.is_admin()) then raise exception 'Only the Market owner can manage the team'; end if;
  if s.email is null and nullif(trim(p_name), '') is null then raise exception 'A PIN-only team member needs a name'; end if;
  update public.market_staff set name = nullif(left(trim(p_name), 80), ''), title = nullif(left(trim(p_title), 40), ''), permissions = app.clean_perms(p_permissions) where id = p_member_id;
end $$;

create or replace function app.pin_ok(p_pin text) returns boolean language sql immutable set search_path = '' as $$
  select p_pin ~ '^[0-9]{4,6}$'
    and p_pin !~ '^(.)\1+$'
    and position(p_pin in '0123456789') = 0 and position(p_pin in '9876543210') = 0
$$;

create or replace function app.owner_set_pin(p_member_id uuid, p_pin text) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.market_staff;
begin
  select * into s from public.market_staff where id = p_member_id;
  if not found or not (app.owns_market(s.market_id) or app.is_admin()) then raise exception 'Only the Market owner can set PINs'; end if;
  if p_pin is null or not app.pin_ok(p_pin) then raise exception 'Use 4 to 6 digits, not all the same and not straight up or down (like 1234)'; end if;
  update public.market_staff set pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 8)), pin_set_at = now(), pin_fails = 0, pin_locked_until = null where id = p_member_id;
  perform app.log('team_pin_set', null, jsonb_build_object('market_id', s.market_id, 'member_id', p_member_id));
end $$;

create or replace function app.owner_clear_pin(p_member_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.market_staff;
begin
  select * into s from public.market_staff where id = p_member_id;
  if not found or not (app.owns_market(s.market_id) or app.is_admin()) then raise exception 'Only the Market owner can change PINs'; end if;
  update public.market_staff set pin_hash = null, pin_set_at = null, pin_fails = 0, pin_locked_until = null where id = p_member_id;
  update public.vm_registers set acting_staff_id = null, acting_until = null where acting_staff_id = p_member_id;
end $$;

-- ---------- owner: registers ----------
create or replace function app.new_pair_code() returns text language plpgsql volatile set search_path = '' as $$
declare a text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; b bytea := extensions.gen_random_bytes(8); c text := ''; i int;
begin for i in 0..7 loop c := c || substr(a, (get_byte(b, i) % 32) + 1, 1); end loop; return c; end $$;

-- Create a register, or get a new pairing code for one (this unpairs the device it had). Codes work once, for 30 minutes.
create or replace function app.owner_register_code(p_market_id uuid, p_register_id uuid, p_label text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_register_id; v_code text := app.new_pair_code(); r public.vm_registers;
begin
  if not app.owns_market(p_market_id) and not app.is_admin() then raise exception 'Only the Market owner can set up registers'; end if;
  if v_id is null then
    if (select count(*) from public.vm_registers where market_id = p_market_id) >= 20 then raise exception 'A Market can have up to 20 registers'; end if;
    insert into public.vm_registers (market_id, label, created_by) values (p_market_id, coalesce(nullif(left(trim(p_label), 40), ''), 'Register'), auth.uid()) returning id into v_id;
  end if;
  update public.vm_registers set pair_code_hash = encode(extensions.digest(v_code, 'sha256'), 'hex'), pair_expires_at = now() + interval '30 minutes',
    user_id = null, acting_staff_id = null, acting_until = null, paired_at = null
    where id = v_id and market_id = p_market_id returning * into r;
  if not found then raise exception 'Register not found'; end if;
  return jsonb_build_object('id', r.id, 'label', r.label, 'code', v_code, 'expires_at', r.pair_expires_at);
end $$;

create or replace function app.owner_register_save(p_register_id uuid, p_label text, p_idle_minutes integer) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.vm_registers;
begin
  select * into r from public.vm_registers where id = p_register_id;
  if not found or not (app.owns_market(r.market_id) or app.is_admin()) then raise exception 'Only the Market owner can change registers'; end if;
  update public.vm_registers set label = coalesce(nullif(left(trim(p_label), 40), ''), label), idle_minutes = least(greatest(coalesce(p_idle_minutes, 5), 1), 60) where id = p_register_id;
end $$;

create or replace function app.owner_register_remove(p_register_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.vm_registers;
begin
  select * into r from public.vm_registers where id = p_register_id;
  if not found or not (app.owns_market(r.market_id) or app.is_admin()) then raise exception 'Only the Market owner can remove registers'; end if;
  delete from public.vm_registers where id = p_register_id;
end $$;

-- ---------- the register device ----------
create or replace function app.register_pair(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.vm_registers;
begin
  if auth.uid() is null or not coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then raise exception 'Pair a register from the register screen on the device itself'; end if;
  if exists (select 1 from public.vm_registers where user_id = auth.uid()) then raise exception 'This device is already a register'; end if;
  select * into r from public.vm_registers
    where pair_code_hash = encode(extensions.digest(upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')), 'sha256'), 'hex') and pair_expires_at > now() for update;
  if not found then raise exception 'That code is not right or has expired. Ask the owner for a new one'; end if;
  update public.vm_registers set user_id = auth.uid(), paired_at = now(), last_seen_at = now(), pair_code_hash = null, pair_expires_at = null where id = r.id;
  return jsonb_build_object('id', r.id, 'label', r.label);
end $$;

create or replace function app.register_status() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.vm_registers; v_acting jsonb;
begin
  select * into r from public.vm_registers where user_id = auth.uid();
  if not found then return null; end if;
  update public.vm_registers set last_seen_at = now() where id = r.id;
  if r.acting_staff_id is not null and r.acting_until > now() then
    select jsonb_build_object('staff_id', s.id, 'name', coalesce(s.name, split_part(s.email, '@', 1)), 'title', s.title, 'until', r.acting_until) into v_acting
    from public.market_staff s where s.id = r.acting_staff_id;
  end if;
  return jsonb_build_object('id', r.id, 'label', r.label, 'market_id', r.market_id, 'idle_minutes', r.idle_minutes,
    'market_name', (select name from public.markets where id = r.market_id), 'acting', v_acting,
    'clock_on', app.module_on('staffing', r.market_id),
    'clerks', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', coalesce(s.name, split_part(s.email, '@', 1)), 'title', s.title,
        'locked', s.pin_locked_until > now(), 'clocked_in', exists (select 1 from public.vm_punches p where p.staff_id = s.id and p.clock_out is null))
        order by lower(coalesce(s.name, s.email))), '[]')
      from public.market_staff s where s.market_id = r.market_id and s.pin_hash is not null));
end $$;

-- Checks a PIN. Never raises on a wrong PIN, so the failed-try count is kept: five wrong tries lock that person for 15 minutes.
create or replace function app.register_check_pin(p_staff_id uuid, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.vm_registers; s public.market_staff;
begin
  select * into r from public.vm_registers where user_id = auth.uid();
  if not found then return jsonb_build_object('ok', false, 'error', 'This device is not a register'); end if;
  select * into s from public.market_staff where id = p_staff_id and market_id = r.market_id for update;
  if not found or s.pin_hash is null then return jsonb_build_object('ok', false, 'error', 'Pick your name again'); end if;
  if s.pin_locked_until > now() then
    return jsonb_build_object('ok', false, 'error', format('Too many wrong tries. Try again in %s minutes, or ask the owner to reset your PIN', ceil(extract(epoch from s.pin_locked_until - now()) / 60)::int));
  end if;
  if extensions.crypt(coalesce(p_pin, ''), s.pin_hash) <> s.pin_hash then
    update public.market_staff set pin_fails = pin_fails + 1, pin_locked_until = case when pin_fails + 1 >= 5 then now() + interval '15 minutes' end where id = s.id;
    return jsonb_build_object('ok', false, 'error', case when s.pin_fails + 1 >= 5 then 'Too many wrong tries. Locked for 15 minutes' else 'Wrong PIN' end);
  end if;
  update public.market_staff set pin_fails = 0, pin_locked_until = null, last_used_at = now() where id = s.id;
  return jsonb_build_object('ok', true, 'register_id', r.id, 'market_id', r.market_id);
end $$;

create or replace function app.register_unlock(p_staff_id uuid, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb := app.register_check_pin(p_staff_id, p_pin);
begin
  if not (v ->> 'ok')::boolean then return v; end if;
  update public.vm_registers set acting_staff_id = p_staff_id, acting_since = now(), acting_until = now() + interval '12 hours' where id = (v ->> 'register_id')::uuid;
  return jsonb_build_object('ok', true);
end $$;

create or replace function app.register_lock() returns void
language sql security definer set search_path = '' as $$
  update public.vm_registers set acting_staff_id = null, acting_until = null where user_id = auth.uid()
$$;

-- Clock in or out from the lock screen with a PIN, without unlocking the register.
create or replace function app.register_clock(p_staff_id uuid, p_pin text, p_break_minutes integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb := app.register_check_pin(p_staff_id, p_pin); v_m uuid; p public.vm_punches;
begin
  if not (v ->> 'ok')::boolean then return v; end if;
  v_m := (v ->> 'market_id')::uuid;
  if not app.module_on('staffing', v_m) then return jsonb_build_object('ok', false, 'error', 'The time clock is off for this Market'); end if;
  select * into p from public.vm_punches where staff_id = p_staff_id and clock_out is null for update;
  if not found then
    insert into public.vm_punches (market_id, staff_id, clock_in, note) values (v_m, p_staff_id, now(), 'Register');
    return jsonb_build_object('ok', true, 'action', 'in', 'at', now());
  end if;
  if now() - p.clock_in > interval '20 hours' then return jsonb_build_object('ok', false, 'error', 'This shift is over 20 hours. Ask a manager to fix the punch'); end if;
  if coalesce(p_break_minutes, 0) * interval '1 minute' >= now() - p.clock_in then return jsonb_build_object('ok', false, 'error', 'The break is longer than the shift'); end if;
  update public.vm_punches set clock_out = now(), break_minutes = greatest(coalesce(p_break_minutes, 0), 0) where id = p.id;
  return jsonb_build_object('ok', true, 'action', 'out', 'at', now(),
    'hours', round((extract(epoch from now() - p.clock_in) / 3600.0 - greatest(coalesce(p_break_minutes, 0), 0) / 60.0)::numeric, 2));
end $$;

-- The device stops being a register (the app then signs it out).
create or replace function app.register_leave() returns void
language sql security definer set search_path = '' as $$
  update public.vm_registers set user_id = null, acting_staff_id = null, acting_until = null, paired_at = null where user_id = auth.uid()
$$;

-- ---------- grants and public wrappers ----------
revoke execute on function app.acting_staff(uuid), app.stamp_staff(), app.clean_perms(jsonb), app.owner_add_pin_member(uuid, text, text, jsonb), app.owner_update_member(uuid, text, text, jsonb),
  app.pin_ok(text), app.owner_set_pin(uuid, text), app.owner_clear_pin(uuid), app.new_pair_code(), app.owner_register_code(uuid, uuid, text), app.owner_register_save(uuid, text, integer),
  app.owner_register_remove(uuid), app.register_pair(text), app.register_status(), app.register_check_pin(uuid, text), app.register_unlock(uuid, text), app.register_lock(),
  app.register_clock(uuid, text, integer), app.register_leave() from public, anon;
grant execute on function app.acting_staff(uuid), app.clean_perms(jsonb), app.owner_add_pin_member(uuid, text, text, jsonb), app.owner_update_member(uuid, text, text, jsonb),
  app.pin_ok(text), app.owner_set_pin(uuid, text), app.owner_clear_pin(uuid), app.new_pair_code(), app.owner_register_code(uuid, uuid, text), app.owner_register_save(uuid, text, integer),
  app.owner_register_remove(uuid), app.register_pair(text), app.register_status(), app.register_check_pin(uuid, text), app.register_unlock(uuid, text), app.register_lock(),
  app.register_clock(uuid, text, integer), app.register_leave() to authenticated;

create function public.owner_add_pin_member(p_market_id uuid, p_name text, p_title text default null, p_permissions jsonb default '{}') returns uuid language sql security invoker set search_path = '' as $$ select app.owner_add_pin_member(p_market_id, p_name, p_title, p_permissions) $$;
create function public.owner_update_member(p_member_id uuid, p_name text, p_title text, p_permissions jsonb) returns void language sql security invoker set search_path = '' as $$ select app.owner_update_member(p_member_id, p_name, p_title, p_permissions) $$;
create function public.owner_set_pin(p_member_id uuid, p_pin text) returns void language sql security invoker set search_path = '' as $$ select app.owner_set_pin(p_member_id, p_pin) $$;
create function public.owner_clear_pin(p_member_id uuid) returns void language sql security invoker set search_path = '' as $$ select app.owner_clear_pin(p_member_id) $$;
create function public.owner_register_code(p_market_id uuid, p_register_id uuid default null, p_label text default null) returns jsonb language sql security invoker set search_path = '' as $$ select app.owner_register_code(p_market_id, p_register_id, p_label) $$;
create function public.owner_register_save(p_register_id uuid, p_label text, p_idle_minutes integer) returns void language sql security invoker set search_path = '' as $$ select app.owner_register_save(p_register_id, p_label, p_idle_minutes) $$;
create function public.owner_register_remove(p_register_id uuid) returns void language sql security invoker set search_path = '' as $$ select app.owner_register_remove(p_register_id) $$;
create function public.register_pair(p_code text) returns jsonb language sql security invoker set search_path = '' as $$ select app.register_pair(p_code) $$;
create function public.register_status() returns jsonb language sql security invoker set search_path = '' as $$ select app.register_status() $$;
create function public.register_unlock(p_staff_id uuid, p_pin text) returns jsonb language sql security invoker set search_path = '' as $$ select app.register_unlock(p_staff_id, p_pin) $$;
create function public.register_lock() returns void language sql security invoker set search_path = '' as $$ select app.register_lock() $$;
create function public.register_clock(p_staff_id uuid, p_pin text, p_break_minutes integer default 0) returns jsonb language sql security invoker set search_path = '' as $$ select app.register_clock(p_staff_id, p_pin, p_break_minutes) $$;
create function public.register_leave() returns void language sql security invoker set search_path = '' as $$ select app.register_leave() $$;
revoke execute on function public.owner_add_pin_member(uuid, text, text, jsonb), public.owner_update_member(uuid, text, text, jsonb), public.owner_set_pin(uuid, text), public.owner_clear_pin(uuid),
  public.owner_register_code(uuid, uuid, text), public.owner_register_save(uuid, text, integer), public.owner_register_remove(uuid), public.register_pair(text), public.register_status(),
  public.register_unlock(uuid, text), public.register_lock(), public.register_clock(uuid, text, integer), public.register_leave() from public, anon;
grant execute on function public.owner_add_pin_member(uuid, text, text, jsonb), public.owner_update_member(uuid, text, text, jsonb), public.owner_set_pin(uuid, text), public.owner_clear_pin(uuid),
  public.owner_register_code(uuid, uuid, text), public.owner_register_save(uuid, text, integer), public.owner_register_remove(uuid), public.register_pair(text), public.register_status(),
  public.register_unlock(uuid, text), public.register_lock(), public.register_clock(uuid, text, integer), public.register_leave() to authenticated;

-- ---------- demo clerks (PIN-only; the owner sets their PINs in Team & modules) ----------
insert into public.market_staff (market_id, email, name, title, permissions)
select 'b0000000-0000-4000-8000-000000000001', null, x.name, x.title, x.perms::jsonb
from (values ('Demo Clerk - Register', 'Register clerk', '{"redeem":"edit","checkout":"edit","inventory":"view","holds":"edit","rewards":"edit","gate":"edit"}'),
             ('Demo Clerk - Gate', 'Gate volunteer', '{"gate":"edit"}')) x(name, title, perms)
where exists (select 1 from public.markets where id = 'b0000000-0000-4000-8000-000000000001')
  and not exists (select 1 from public.market_staff s where s.market_id = 'b0000000-0000-4000-8000-000000000001' and s.name = x.name);
