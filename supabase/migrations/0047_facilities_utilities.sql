-- Facilities and utilities (module 'facilities').
-- Work orders (staff and vendors report problems; staff assign and close them),
-- booth add-ons and metered electric billed to vendor accounts, and a calendar of inspections, licenses and permits.

insert into public.features (key, name, description, status) values
  ('facilities', 'Facilities and utilities', 'Maintenance requests from staff and vendors, booth electric and add-on charges on vendor accounts, and reminders for inspections, licenses and permits.', 'admins');

alter table public.vm_ledger drop constraint if exists vm_ledger_kind_check;
alter table public.vm_ledger add constraint vm_ledger_kind_check check (kind in ('rent','late_fee','other_charge','utility','payment','credit','sales_credit','payout'));
alter table public.vm_settings add column if not exists electric_rate_cents numeric(8,3) not null default 0 check (electric_rate_cents >= 0),  -- per kWh
  add column if not exists next_wo_no integer not null default 1;

-- ---------- work orders ----------
create table public.vm_work_orders (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets(id) on delete cascade,
  wo_number text not null,
  title text not null check (char_length(title) between 1 and 120),
  details text check (char_length(details) <= 1000),
  location text check (char_length(location) <= 80),
  space_id uuid references public.vm_spaces(id) on delete set null,
  category text not null default 'repair' check (category in ('repair','electric','plumbing','hvac','cleaning','safety','pest','grounds','other')),
  priority text not null default 'normal' check (priority in ('low','normal','urgent')),
  status text not null default 'open' check (status in ('open','in_progress','waiting','done','canceled')),
  reported_by uuid references auth.users(id) default auth.uid(),
  vendor_id uuid references public.vm_vendors(id) on delete set null, -- set when a vendor reports it
  assigned_to uuid references public.market_staff(id) on delete set null,
  due_on date,
  cost_cents integer check (cost_cents >= 0),
  resolution text check (char_length(resolution) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  done_at timestamptz,
  unique (market_id, wo_number)
);
create index on public.vm_work_orders (market_id, status, created_at desc);

create or replace function app.vm_wo_before() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if tg_op = 'INSERT' then
    insert into public.vm_settings (market_id) values (new.market_id) on conflict do nothing;
    update public.vm_settings set next_wo_no = next_wo_no + 1 where market_id = new.market_id returning next_wo_no - 1 into n;
    new.wo_number := 'W-' || lpad(n::text, 4, '0');
  end if;
  if new.space_id is not null and (select market_id from public.vm_spaces where id = new.space_id) is distinct from new.market_id then raise exception 'That space belongs to a different Market'; end if;
  if new.vendor_id is not null and (select market_id from public.vm_vendors where id = new.vendor_id) is distinct from new.market_id then raise exception 'That vendor belongs to a different Market'; end if;
  if new.assigned_to is not null and (select market_id from public.market_staff where id = new.assigned_to) is distinct from new.market_id then raise exception 'That person is not on this Market''s team'; end if;
  new.updated_at := now();
  new.done_at := case when new.status = 'done' then coalesce(new.done_at, now()) else null end;
  return new;
end $$;
create trigger vm_work_orders_before before insert or update on public.vm_work_orders for each row execute function app.vm_wo_before();

alter table public.vm_work_orders enable row level security;
revoke all on public.vm_work_orders from anon;
grant select, insert, update, delete on public.vm_work_orders to authenticated;
create policy "team: read work orders" on public.vm_work_orders for select to authenticated using (app.can(market_id, 'facilities', 'view'));
create policy "team: add work orders" on public.vm_work_orders for insert to authenticated with check (app.can(market_id, 'facilities', 'edit'));
create policy "team: update work orders" on public.vm_work_orders for update to authenticated using (app.can(market_id, 'facilities', 'edit')) with check (app.can(market_id, 'facilities', 'edit'));
create policy "team: delete work orders" on public.vm_work_orders for delete to authenticated using (app.can(market_id, 'facilities', 'manage'));
create policy "vendors read their requests" on public.vm_work_orders for select to authenticated
  using (vendor_id is not null and app.module_on('facilities', market_id) and app.is_vendor_self(vendor_id));

-- A vendor reports a problem at their booth.
create or replace function app.vendor_report_problem(p_vendor_id uuid, p_title text, p_details text, p_category text, p_priority text) returns text
language plpgsql security definer set search_path = '' as $$
declare v public.vm_vendors; v_no text;
begin
  select * into v from public.vm_vendors where id = p_vendor_id;
  if not found or not (app.module_on('facilities', v.market_id) and app.is_vendor_self(v.id)) then raise exception 'Vendor not found'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Say what the problem is'; end if;
  if (select count(*) from public.vm_work_orders where vendor_id = v.id and created_at > now() - interval '1 day') >= 10 then raise exception 'You have sent a lot of requests today. Please talk to the Market office'; end if;
  insert into public.vm_work_orders (market_id, title, details, category, priority, vendor_id, location)
    values (v.market_id, left(trim(p_title), 120), nullif(left(trim(p_details), 1000), ''), coalesce(nullif(p_category, ''), 'repair'),
            case when p_priority = 'urgent' then 'urgent' else 'normal' end, v.id, 'Booth of ' || left(v.name, 60))
    returning wo_number into v_no;
  return v_no;
end $$;

-- ---------- booth add-ons and metered electric ----------
create table public.vm_addons (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets(id) on delete cascade,
  vendor_id uuid not null references public.vm_vendors(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 60),
  monthly_cents integer not null check (monthly_cents between 1 and 100000),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.vm_addon_postings (
  addon_id uuid not null references public.vm_addons(id) on delete cascade,
  period text not null check (period ~ '^\d{4}-\d{2}$'),
  ledger_id uuid,
  primary key (addon_id, period)
);
create table public.vm_meters (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets(id) on delete cascade,
  vendor_id uuid not null references public.vm_vendors(id) on delete cascade,
  label text not null default 'Electric' check (char_length(label) <= 40),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.vm_meter_readings (
  id uuid primary key default gen_random_uuid(),
  meter_id uuid not null references public.vm_meters(id) on delete cascade,
  market_id uuid not null references public.markets(id) on delete cascade,
  read_on date not null,
  reading numeric(12,2) not null check (reading >= 0),
  read_by uuid references auth.users(id) default auth.uid(),
  ledger_id uuid,          -- set when the use since the previous reading was billed
  billed_kwh numeric(12,2),
  billed_cents integer,
  created_at timestamptz not null default now(),
  unique (meter_id, read_on)
);
create trigger vm_addons_same_market before insert or update on public.vm_addons for each row execute function app.vm_same_market();
create trigger vm_meters_same_market before insert or update on public.vm_meters for each row execute function app.vm_same_market();
create or replace function app.vm_reading_same_market() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select market_id from public.vm_meters where id = new.meter_id) is distinct from new.market_id then raise exception 'That meter belongs to a different Market'; end if;
  return new;
end $$;
create trigger vm_meter_readings_same_market before insert or update on public.vm_meter_readings for each row execute function app.vm_reading_same_market();

alter table public.vm_addons enable row level security;
alter table public.vm_addon_postings enable row level security;
alter table public.vm_meters enable row level security;
alter table public.vm_meter_readings enable row level security;
revoke all on public.vm_addons, public.vm_addon_postings, public.vm_meters, public.vm_meter_readings from anon;
grant select, insert, update, delete on public.vm_addons, public.vm_meters to authenticated;
grant select, insert, delete on public.vm_meter_readings to authenticated;
grant select on public.vm_addon_postings to authenticated;
create policy "team: read add-ons" on public.vm_addons for select to authenticated using (app.can(market_id, 'facilities', 'view'));
create policy "team: add-ons" on public.vm_addons for all to authenticated using (app.can(market_id, 'facilities', 'manage')) with check (app.can(market_id, 'facilities', 'manage'));
create policy "vendors read own add-ons" on public.vm_addons for select to authenticated using (app.module_on('facilities', market_id) and app.is_vendor_self(vendor_id));
create policy "team: read postings" on public.vm_addon_postings for select to authenticated
  using (exists (select 1 from public.vm_addons a where a.id = addon_id and app.can(a.market_id, 'facilities', 'view')));
create policy "team: read meters" on public.vm_meters for select to authenticated using (app.can(market_id, 'facilities', 'view'));
create policy "team: meters" on public.vm_meters for all to authenticated using (app.can(market_id, 'facilities', 'manage')) with check (app.can(market_id, 'facilities', 'manage'));
create policy "team: read readings" on public.vm_meter_readings for select to authenticated using (app.can(market_id, 'facilities', 'view'));
create policy "team: record readings" on public.vm_meter_readings for insert to authenticated with check (app.can(market_id, 'facilities', 'edit') and ledger_id is null);
create policy "team: remove unbilled readings" on public.vm_meter_readings for delete to authenticated using (app.can(market_id, 'facilities', 'edit') and ledger_id is null);

-- Post a month's add-ons and any unbilled electric use to vendor accounts (Manage). Safe to run twice: nothing is billed twice.
create or replace function app.post_utilities(p_market_id uuid, p_period text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record; r record; v_prev numeric; v_kwh numeric; v_cents int; v_rate numeric; v_lid uuid; n_add int := 0; n_el int := 0; v_total int := 0; v_on date;
begin
  if not app.can(p_market_id, 'facilities', 'manage') then raise exception 'You need Facilities: Manage to bill vendors'; end if;
  if p_period !~ '^\d{4}-\d{2}$' then raise exception 'Choose a month'; end if;
  v_on := (p_period || '-01')::date;
  select electric_rate_cents into v_rate from public.vm_settings where market_id = p_market_id;
  for a in select ad.* from public.vm_addons ad join public.vm_vendors v on v.id = ad.vendor_id
           where ad.market_id = p_market_id and ad.active and v.status = 'active'
             and not exists (select 1 from public.vm_addon_postings p where p.addon_id = ad.id and p.period = p_period) loop
    insert into public.vm_ledger (market_id, vendor_id, entry_on, kind, amount_cents, period, memo, created_by)
      values (p_market_id, a.vendor_id, v_on, 'utility', a.monthly_cents, p_period, a.label || ' ' || to_char(v_on, 'Mon YYYY'), auth.uid()) returning id into v_lid;
    insert into public.vm_addon_postings (addon_id, period, ledger_id) values (a.id, p_period, v_lid);
    n_add := n_add + 1; v_total := v_total + a.monthly_cents;
  end loop;
  if coalesce(v_rate, 0) > 0 then
    for r in select rd.*, m.vendor_id, m.label from public.vm_meter_readings rd join public.vm_meters m on m.id = rd.meter_id
             where rd.market_id = p_market_id and rd.ledger_id is null and rd.read_on < (v_on + interval '1 month')::date order by rd.meter_id, rd.read_on loop
      select reading into v_prev from public.vm_meter_readings where meter_id = r.meter_id and read_on < r.read_on order by read_on desc limit 1;
      if v_prev is null then continue; end if; -- first reading is the starting point
      v_kwh := greatest(r.reading - v_prev, 0);
      v_cents := round(v_kwh * v_rate);
      if v_cents > 0 then
        insert into public.vm_ledger (market_id, vendor_id, entry_on, kind, amount_cents, period, memo, created_by)
          values (p_market_id, r.vendor_id, r.read_on, 'utility', v_cents, p_period,
                  r.label || ': ' || trim(to_char(v_kwh, 'FM999,990.##')) || ' kWh to ' || to_char(r.read_on, 'Mon DD') || ' at ' || trim(to_char(v_rate, 'FM990.0##')) || '¢', auth.uid()) returning id into v_lid;
        n_el := n_el + 1; v_total := v_total + v_cents;
      else v_lid := null; end if;
      update public.vm_meter_readings set ledger_id = coalesce(v_lid, '00000000-0000-0000-0000-000000000000'), billed_kwh = v_kwh, billed_cents = v_cents where id = r.id;
    end loop;
  end if;
  perform app.log('utilities_posted', null, jsonb_build_object('market_id', p_market_id, 'period', p_period, 'addons', n_add, 'electric', n_el, 'total_cents', v_total));
  return jsonb_build_object('addons', n_add, 'electric', n_el, 'total_cents', v_total);
end $$;

-- ---------- inspections, licenses and permits ----------
create table public.vm_compliance (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 100),
  kind text not null default 'inspection' check (kind in ('inspection','license','permit','insurance','certificate','other')),
  authority text check (char_length(authority) <= 100),
  due_on date not null,
  repeat_months integer check (repeat_months between 1 and 120),
  last_done_on date,
  remind_days integer not null default 30 check (remind_days between 0 and 365),
  doc_url text check (char_length(doc_url) <= 500),
  notes text check (char_length(notes) <= 500),
  created_at timestamptz not null default now()
);
create index on public.vm_compliance (market_id, due_on);
alter table public.vm_compliance enable row level security;
revoke all on public.vm_compliance from anon;
grant select, insert, update, delete on public.vm_compliance to authenticated;
create policy "team: read compliance" on public.vm_compliance for select to authenticated using (app.can(market_id, 'facilities', 'view'));
create policy "team: compliance" on public.vm_compliance for all to authenticated using (app.can(market_id, 'facilities', 'edit')) with check (app.can(market_id, 'facilities', 'edit'));

create or replace function app.facilities_settings(p_market_id uuid, p_rate numeric) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.can(p_market_id, 'facilities', 'manage') then raise exception 'You need Facilities: Manage'; end if;
  insert into public.vm_settings (market_id) values (p_market_id) on conflict do nothing;
  update public.vm_settings set electric_rate_cents = greatest(coalesce(p_rate, 0), 0) where market_id = p_market_id;
end $$;

drop policy "team: read settings" on public.vm_settings;
create policy "team: read settings" on public.vm_settings for select to authenticated
  using (app.can(market_id, 'checkout', 'view') or app.can(market_id, 'inventory', 'view') or app.can(market_id, 'holds', 'view') or app.can(market_id, 'gate', 'view')
      or app.can(market_id, 'pricing', 'view') or app.can(market_id, 'facilities', 'view'));
-- Facilities staff need vendor names and spaces.
drop policy "team: read vendors" on public.vm_vendors;
create policy "team: read vendors" on public.vm_vendors for select to authenticated
  using (app.can(market_id, 'vendor_mgmt', 'view') or app.can(market_id, 'inventory', 'view') or app.can(market_id, 'audits', 'view') or app.can(market_id, 'intake', 'view') or app.can(market_id, 'facilities', 'view'));
drop policy "team: read spaces" on public.vm_spaces;
create policy "team: read spaces" on public.vm_spaces for select to authenticated
  using (app.can(market_id, 'vendor_mgmt', 'view') or app.can(market_id, 'floor_plan', 'view') or app.can(market_id, 'audits', 'view') or app.can(market_id, 'facilities', 'view'));

do $$
declare r record; def text;
begin
  for r in select * from (values
    ('my_vendor_records', $a$'pricing_on', app.can_price_guide(v.market_id)$a$, $b$'pricing_on', app.can_price_guide(v.market_id), 'facilities_on', app.module_on('facilities', v.market_id)$b$),
    ('my_market_access', $a$'intake','pricing']$a$, $b$'intake','pricing','facilities']$b$),
    ('owner_save_member', $a$'intake','pricing')$a$, $b$'intake','pricing','facilities')$b$)
  ) as t(fn, old, new) loop
    select pg_get_functiondef(p.oid) into def from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname = r.fn;
    if def is null or position(r.old in def) = 0 then raise exception 'Text not found in app.%: %', r.fn, left(r.old, 40); end if;
    execute replace(def, r.old, r.new);
  end loop;
end $$;

revoke execute on function app.vm_wo_before(), app.vm_reading_same_market(), app.vendor_report_problem(uuid, text, text, text, text), app.post_utilities(uuid, text), app.facilities_settings(uuid, numeric) from public, anon;
grant execute on function app.vendor_report_problem(uuid, text, text, text, text), app.post_utilities(uuid, text), app.facilities_settings(uuid, numeric) to authenticated;
create function public.vendor_report_problem(p_vendor_id uuid, p_title text, p_details text default null, p_category text default 'repair', p_priority text default 'normal') returns text
  language sql security invoker set search_path = '' as $$ select app.vendor_report_problem(p_vendor_id, p_title, p_details, p_category, p_priority) $$;
create function public.post_utilities(p_market_id uuid, p_period text) returns jsonb language sql security invoker set search_path = '' as $$ select app.post_utilities(p_market_id, p_period) $$;
create function public.facilities_settings(p_market_id uuid, p_rate numeric) returns void language sql security invoker set search_path = '' as $$ select app.facilities_settings(p_market_id, p_rate) $$;
revoke execute on function public.vendor_report_problem(uuid, text, text, text, text), public.post_utilities(uuid, text), public.facilities_settings(uuid, numeric) from public, anon;
grant execute on function public.vendor_report_problem(uuid, text, text, text, text), public.post_utilities(uuid, text), public.facilities_settings(uuid, numeric) to authenticated;
