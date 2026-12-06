-- Staff scheduling and time clock (module 'staffing').
-- Every team member of a Market that has the module on can see the published schedule, clock in and out, and see their own hours.
-- Staffing: View sees everyone's hours; Edit builds and publishes the schedule; Manage fixes punches, approves and exports.
-- Punch times come from the database clock, never from the phone.

insert into public.features (key, name, description, status) values
  ('staffing', 'Staff schedule and time clock', 'Weekly schedules, clock in and out from a phone, punch corrections with reasons, approved timesheets and a payroll export.', 'admins');

create or replace function app.my_staff_id(p_market_id uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select s.id from public.market_staff s
  where s.market_id = p_market_id and s.email = lower(auth.jwt() ->> 'email')
    and coalesce((auth.jwt() ->> 'email_verified')::boolean, (select u.email_confirmed_at is not null from auth.users u where u.id = auth.uid()), false)
$$;

create table public.vm_shifts (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets(id) on delete cascade,
  staff_id uuid not null references public.market_staff(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  position text check (char_length(position) <= 40),
  note text check (char_length(note) <= 200),
  published boolean not null default false,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  check (ends_at > starts_at and ends_at - starts_at <= interval '16 hours')
);
create index on public.vm_shifts (market_id, starts_at);
create index on public.vm_shifts (staff_id, starts_at);

create table public.vm_punches (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets(id) on delete cascade,
  staff_id uuid not null references public.market_staff(id) on delete cascade,
  clock_in timestamptz not null,
  clock_out timestamptz,
  break_minutes integer not null default 0 check (break_minutes between 0 and 240),
  note text check (char_length(note) <= 200),
  edited_by uuid references auth.users(id),
  edited_at timestamptz,
  edit_reason text check (char_length(edit_reason) <= 300),
  original jsonb,
  approved_at timestamptz,
  approved_by uuid references auth.users(id),
  check (clock_out is null or (clock_out > clock_in and clock_out - clock_in <= interval '20 hours'))
);
create index on public.vm_punches (market_id, clock_in);
create index on public.vm_punches (staff_id, clock_in);
create unique index vm_punches_one_open on public.vm_punches (staff_id) where clock_out is null;

create or replace function app.vm_staff_same_market() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select market_id from public.market_staff where id = new.staff_id) is distinct from new.market_id then raise exception 'That person is not on this Market''s team'; end if;
  return new;
end $$;
create trigger vm_shifts_same_market before insert or update on public.vm_shifts for each row execute function app.vm_staff_same_market();
create trigger vm_punches_same_market before insert or update on public.vm_punches for each row execute function app.vm_staff_same_market();

alter table public.vm_shifts enable row level security;
alter table public.vm_punches enable row level security;
revoke all on public.vm_shifts, public.vm_punches from anon;
grant select, insert, update, delete on public.vm_shifts to authenticated;
grant select on public.vm_punches to authenticated;

create policy "team: read schedule" on public.vm_shifts for select to authenticated
  using (app.can(market_id, 'staffing', 'view') or (published and app.module_on('staffing', market_id) and app.my_staff_id(market_id) is not null));
create policy "team: build schedule" on public.vm_shifts for all to authenticated
  using (app.can(market_id, 'staffing', 'edit')) with check (app.can(market_id, 'staffing', 'edit'));
create policy "team: read time" on public.vm_punches for select to authenticated
  using (app.can(market_id, 'staffing', 'view') or (app.module_on('staffing', market_id) and staff_id = app.my_staff_id(market_id)));

-- Names for the schedule (market_staff itself stays owner-only).
create or replace function app.team_roster(p_market_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', coalesce(s.name, split_part(s.email, '@', 1)), 'title', s.title) order by s.name), '[]')
  from public.market_staff s
  where s.market_id = p_market_id and app.module_on('staffing', p_market_id) and (app.can(p_market_id, 'staffing', 'view') or app.my_staff_id(p_market_id) is not null)
$$;

create or replace function app.clock_in(p_market_id uuid, p_note text) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare v_staff uuid := app.my_staff_id(p_market_id);
begin
  if v_staff is null or not app.module_on('staffing', p_market_id) then raise exception 'You are not on this Market''s time clock'; end if;
  if exists (select 1 from public.vm_punches where staff_id = v_staff and clock_out is null) then raise exception 'You are already clocked in'; end if;
  insert into public.vm_punches (market_id, staff_id, clock_in, note) values (p_market_id, v_staff, now(), nullif(left(trim(p_note), 200), ''));
  update public.market_staff set user_id = auth.uid(), last_used_at = now() where id = v_staff;
  return now();
end $$;

create or replace function app.clock_out(p_market_id uuid, p_break_minutes integer, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_staff uuid := app.my_staff_id(p_market_id); p public.vm_punches;
begin
  if v_staff is null or not app.module_on('staffing', p_market_id) then raise exception 'You are not on this Market''s time clock'; end if;
  select * into p from public.vm_punches where staff_id = v_staff and clock_out is null for update;
  if not found then raise exception 'You are not clocked in'; end if;
  if now() - p.clock_in > interval '20 hours' then raise exception 'This shift is over 20 hours. Ask a manager to fix the punch'; end if;
  if coalesce(p_break_minutes, 0) * interval '1 minute' >= now() - p.clock_in then raise exception 'The break is longer than the shift'; end if;
  update public.vm_punches set clock_out = now(), break_minutes = greatest(coalesce(p_break_minutes, 0), 0),
    note = coalesce(nullif(left(trim(p_note), 200), ''), note) where id = p.id;
  return jsonb_build_object('clock_in', p.clock_in, 'clock_out', now(),
    'hours', round((extract(epoch from now() - p.clock_in) / 3600.0 - greatest(coalesce(p_break_minutes, 0), 0) / 60.0)::numeric, 2));
end $$;

-- Staffing: Manage fixes or adds punches. The first correction keeps the original times; every change needs a reason and is logged.
create or replace function app.punch_save(p_punch_id uuid, p_market_id uuid, p_staff_id uuid, p_in timestamptz, p_out timestamptz, p_break integer, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare p public.vm_punches; v_id uuid;
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason for the change'; end if;
  if p_punch_id is not null then
    select * into p from public.vm_punches where id = p_punch_id for update;
    if not found or not app.can(p.market_id, 'staffing', 'manage') then raise exception 'Punch not found'; end if;
    if p.approved_at is not null then raise exception 'This time is approved. Unapprove it first'; end if;
    update public.vm_punches set clock_in = p_in, clock_out = p_out, break_minutes = coalesce(p_break, 0), edited_by = auth.uid(), edited_at = now(),
      edit_reason = left(trim(p_reason), 300), original = coalesce(p.original, jsonb_build_object('clock_in', p.clock_in, 'clock_out', p.clock_out, 'break_minutes', p.break_minutes))
      where id = p.id;
    v_id := p.id;
    perform app.log('punch_fixed', null, jsonb_build_object('market_id', p.market_id, 'punch', p.id, 'reason', p_reason));
  else
    if not app.can(p_market_id, 'staffing', 'manage') then raise exception 'You need Staffing: Manage to add time'; end if;
    if p_out is null then raise exception 'A missed punch needs both times'; end if;
    insert into public.vm_punches (market_id, staff_id, clock_in, clock_out, break_minutes, edited_by, edited_at, edit_reason)
      values (p_market_id, p_staff_id, p_in, p_out, coalesce(p_break, 0), auth.uid(), now(), 'Added: ' || left(trim(p_reason), 290)) returning id into v_id;
    perform app.log('punch_added', null, jsonb_build_object('market_id', p_market_id, 'punch', v_id, 'reason', p_reason));
  end if;
  return v_id;
end $$;

create or replace function app.punch_delete(p_punch_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.vm_punches;
begin
  select * into p from public.vm_punches where id = p_punch_id;
  if not found or not app.can(p.market_id, 'staffing', 'manage') then raise exception 'Punch not found'; end if;
  if p.approved_at is not null then raise exception 'This time is approved. Unapprove it first'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason'; end if;
  perform app.log('punch_deleted', null, jsonb_build_object('market_id', p.market_id, 'punch', to_jsonb(p), 'reason', p_reason));
  delete from public.vm_punches where id = p.id;
end $$;

-- Approve (or unapprove) finished punches that started in a date range, in the Market's time zone.
create or replace function app.punches_approve(p_market_id uuid, p_from date, p_to date, p_approve boolean) returns integer
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not app.can(p_market_id, 'staffing', 'manage') then raise exception 'You need Staffing: Manage to approve time'; end if;
  update public.vm_punches set approved_at = case when p_approve then now() end, approved_by = case when p_approve then auth.uid() end
    where market_id = p_market_id and clock_out is not null
      and (clock_in at time zone 'America/Chicago')::date between p_from and p_to
      and (approved_at is null) = p_approve;
  get diagnostics n = row_count;
  perform app.log(case when p_approve then 'time_approved' else 'time_unapproved' end, null, jsonb_build_object('market_id', p_market_id, 'from', p_from, 'to', p_to, 'count', n));
  return n;
end $$;

-- Add 'staffing' to the module lists, and tell each team member whether their Market's time clock is on.
do $$
declare r record; def text;
begin
  for r in select * from (values
    ('my_market_access', $a$'checkout','floor_plan','holds','audits']$a$, $b$'checkout','floor_plan','holds','audits','staffing']$b$),
    ('my_market_access', $a$'role', x.role, 'title', x.title,$a$, $b$'role', x.role, 'title', x.title, 'clock', x.role = 'staff' and app.module_on('staffing', x.id),$b$),
    ('owner_save_member', $a$'checkout','floor_plan','holds','audits')$a$, $b$'checkout','floor_plan','holds','audits','staffing')$b$)
  ) as t(fn, old, new) loop
    select pg_get_functiondef(p.oid) into def from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname = r.fn;
    if def is null or position(r.old in def) = 0 then raise exception 'Text not found in app.%: %', r.fn, left(r.old, 40); end if;
    execute replace(def, r.old, r.new);
  end loop;
end $$;

revoke execute on function app.my_staff_id(uuid), app.vm_staff_same_market(), app.team_roster(uuid), app.clock_in(uuid, text), app.clock_out(uuid, integer, text),
  app.punch_save(uuid, uuid, uuid, timestamptz, timestamptz, integer, text), app.punch_delete(uuid, text), app.punches_approve(uuid, date, date, boolean) from public, anon;
grant execute on function app.my_staff_id(uuid), app.team_roster(uuid), app.clock_in(uuid, text), app.clock_out(uuid, integer, text),
  app.punch_save(uuid, uuid, uuid, timestamptz, timestamptz, integer, text), app.punch_delete(uuid, text), app.punches_approve(uuid, date, date, boolean) to authenticated;

create function public.team_roster(p_market_id uuid) returns jsonb language sql security invoker set search_path = '' as $$ select app.team_roster(p_market_id) $$;
create function public.clock_in(p_market_id uuid, p_note text default null) returns timestamptz language sql security invoker set search_path = '' as $$ select app.clock_in(p_market_id, p_note) $$;
create function public.clock_out(p_market_id uuid, p_break_minutes integer default 0, p_note text default null) returns jsonb language sql security invoker set search_path = '' as $$ select app.clock_out(p_market_id, p_break_minutes, p_note) $$;
create function public.punch_save(p_punch_id uuid, p_market_id uuid, p_staff_id uuid, p_in timestamptz, p_out timestamptz, p_break integer, p_reason text) returns uuid
  language sql security invoker set search_path = '' as $$ select app.punch_save(p_punch_id, p_market_id, p_staff_id, p_in, p_out, p_break, p_reason) $$;
create function public.punch_delete(p_punch_id uuid, p_reason text) returns void language sql security invoker set search_path = '' as $$ select app.punch_delete(p_punch_id, p_reason) $$;
create function public.punches_approve(p_market_id uuid, p_from date, p_to date, p_approve boolean default true) returns integer language sql security invoker set search_path = '' as $$ select app.punches_approve(p_market_id, p_from, p_to, p_approve) $$;
revoke execute on function public.team_roster(uuid), public.clock_in(uuid, text), public.clock_out(uuid, integer, text), public.punch_save(uuid, uuid, uuid, timestamptz, timestamptz, integer, text),
  public.punch_delete(uuid, text), public.punches_approve(uuid, date, date, boolean) from public, anon;
grant execute on function public.team_roster(uuid), public.clock_in(uuid, text), public.clock_out(uuid, integer, text), public.punch_save(uuid, uuid, uuid, timestamptz, timestamptz, integer, text),
  public.punch_delete(uuid, text), public.punches_approve(uuid, date, date, boolean) to authenticated;
