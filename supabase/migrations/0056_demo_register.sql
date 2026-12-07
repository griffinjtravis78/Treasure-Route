-- Demo clerk sign-in: "Sign in as Market clerk" on the Account page turns the browser into a demo register at
-- Route 66 Relics and unlocks a demo clerk without a PIN. Only team members marked is_demo, only on registers
-- marked is_demo, and only for anonymous (register) sessions. Real registers and real clerks still need PINs.

alter table public.market_staff add column if not exists is_demo boolean not null default false;
alter table public.vm_registers add column if not exists is_demo boolean not null default false;
grant select (is_demo) on public.vm_registers to authenticated;

update public.market_staff set is_demo = true
where market_id = 'b0000000-0000-4000-8000-000000000001' and name in ('Demo Clerk - Register', 'Demo Clerk - Gate') and email is null;

-- Start (or restart) the demo register on this device, unlocked as a demo clerk.
create or replace function app.register_demo_start(p_staff_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_m constant uuid := 'b0000000-0000-4000-8000-000000000001'; s public.market_staff; r public.vm_registers;
begin
  if auth.uid() is null or not coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then raise exception 'The demo register runs in its own sign-in'; end if;
  select * into s from public.market_staff
    where market_id = v_m and is_demo and (p_staff_id is null or id = p_staff_id)
    order by (permissions ? 'checkout') desc, name limit 1;
  if not found then raise exception 'No demo clerk is set up'; end if;
  -- Tidy up demo registers left from earlier visits.
  delete from public.vm_registers where is_demo and (user_id is null or coalesce(last_seen_at, created_at) < now() - interval '1 day');
  select * into r from public.vm_registers where user_id = auth.uid();
  if found and not r.is_demo then raise exception 'This device is a real register'; end if;
  if not found then
    insert into public.vm_registers (market_id, label, user_id, idle_minutes, is_demo, paired_at, last_seen_at)
      values (v_m, 'Demo register', auth.uid(), 15, true, now(), now()) returning * into r;
  end if;
  update public.vm_registers set acting_staff_id = s.id, acting_since = now(), acting_until = now() + interval '4 hours', last_seen_at = now() where id = r.id;
  return jsonb_build_object('ok', true, 'register_id', r.id, 'staff', s.name);
end $$;

-- On a demo register's lock screen, a demo clerk signs back in without a PIN.
create or replace function app.register_demo_unlock(p_staff_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.vm_registers;
begin
  select * into r from public.vm_registers where user_id = auth.uid() and is_demo;
  if not found then return jsonb_build_object('ok', false, 'error', 'This is not a demo register'); end if;
  if not exists (select 1 from public.market_staff where id = p_staff_id and market_id = r.market_id and is_demo) then
    return jsonb_build_object('ok', false, 'error', 'Pick a demo clerk'); end if;
  update public.vm_registers set acting_staff_id = p_staff_id, acting_since = now(), acting_until = now() + interval '4 hours', last_seen_at = now() where id = r.id;
  return jsonb_build_object('ok', true);
end $$;

-- Leaving the demo removes the demo register.
create or replace function app.register_demo_end() returns void
language sql security definer set search_path = '' as $$
  delete from public.vm_registers where user_id = auth.uid() and is_demo
$$;

-- register_status: say whether this is a demo register, and on one list the demo clerks (no PIN needed).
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
  return jsonb_build_object('id', r.id, 'label', r.label, 'market_id', r.market_id, 'idle_minutes', r.idle_minutes, 'demo', r.is_demo,
    'market_name', (select name from public.markets where id = r.market_id), 'acting', v_acting,
    'clock_on', app.module_on('staffing', r.market_id),
    'clerks', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', coalesce(s.name, split_part(s.email, '@', 1)), 'title', s.title,
        'locked', s.pin_locked_until > now(), 'demo', r.is_demo and s.is_demo,
        'clocked_in', exists (select 1 from public.vm_punches p where p.staff_id = s.id and p.clock_out is null))
        order by lower(coalesce(s.name, s.email))), '[]')
      from public.market_staff s where s.market_id = r.market_id and (s.pin_hash is not null or (r.is_demo and s.is_demo))));
end $$;

revoke execute on function app.register_demo_start(uuid), app.register_demo_unlock(uuid), app.register_demo_end() from public, anon;
grant execute on function app.register_demo_start(uuid), app.register_demo_unlock(uuid), app.register_demo_end() to authenticated;

create or replace function public.register_demo_start(p_staff_id uuid default null) returns jsonb language sql security invoker set search_path = '' as $$ select app.register_demo_start(p_staff_id) $$;
create or replace function public.register_demo_unlock(p_staff_id uuid) returns jsonb language sql security invoker set search_path = '' as $$ select app.register_demo_unlock(p_staff_id) $$;
create or replace function public.register_demo_end() returns void language sql security invoker set search_path = '' as $$ select app.register_demo_end() $$;
revoke execute on function public.register_demo_start(uuid), public.register_demo_unlock(uuid), public.register_demo_end() from public, anon;
grant execute on function public.register_demo_start(uuid), public.register_demo_unlock(uuid), public.register_demo_end() to authenticated;
