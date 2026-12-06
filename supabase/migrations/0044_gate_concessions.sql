-- Gate admissions and concessions (module 'gate').
-- A tap-button register for the Market's own sales: admission, parking, day-vendor stall fees, food and drinks.
-- These are Market revenue, never credited to vendors, so they stay out of vendor settlements.

insert into public.features (key, name, description, status) values
  ('gate', 'Gate and concessions', 'A tap-button register for admission, parking, day-vendor stalls and the snack bar, with daily headcount and cash totals.', 'admins');

alter table public.vm_settings
  add column if not exists quick_prices_include_tax boolean not null default true,
  add column if not exists next_quick_no integer not null default 1;

create table public.vm_quick_items (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets(id) on delete cascade,
  register text not null check (register in ('gate','concessions')),
  kind text not null check (kind in ('admission','parking','day_stall','food','drink','other')),
  label text not null check (char_length(label) between 1 and 40),
  price_cents integer not null check (price_cents between 0 and 100000),
  taxable boolean not null default true,
  counts_people integer not null default 0 check (counts_people between 0 and 20), -- admission: people per tap (a family pass might be 4)
  active boolean not null default true,
  sort integer not null default 0,
  created_at timestamptz not null default now()
);
create index on public.vm_quick_items (market_id, register, sort);

create table public.vm_quick_sales (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets(id) on delete cascade,
  register text not null check (register in ('gate','concessions')),
  sale_number text not null,
  sold_at timestamptz not null default now(),
  clerk_id uuid references auth.users(id),
  lines jsonb not null,
  people integer not null default 0,
  subtotal_cents integer not null,
  tax_cents integer not null,
  total_cents integer not null,
  method text not null check (method in ('cash','card','check','other')),
  tendered_cents integer, change_cents integer,
  note text check (char_length(note) <= 200),
  status text not null default 'completed' check (status in ('completed','voided')),
  voided_at timestamptz, voided_by uuid references auth.users(id), void_reason text check (char_length(void_reason) <= 300),
  unique (market_id, sale_number)
);
create index on public.vm_quick_sales (market_id, sold_at desc);

alter table public.vm_quick_items enable row level security;
alter table public.vm_quick_sales enable row level security;
revoke all on public.vm_quick_items, public.vm_quick_sales from anon;
grant select, insert, update, delete on public.vm_quick_items to authenticated;
grant select on public.vm_quick_sales to authenticated;
create policy "team: read price list" on public.vm_quick_items for select to authenticated using (app.can(market_id, 'gate', 'edit') or app.can(market_id, 'gate', 'view'));
create policy "team: price list" on public.vm_quick_items for all to authenticated using (app.can(market_id, 'gate', 'manage')) with check (app.can(market_id, 'gate', 'manage'));
create policy "team: read gate sales" on public.vm_quick_sales for select to authenticated
  using (app.can(market_id, 'gate', 'view'));

-- p_lines: [{"item_id": "...", "qty": 2}]
create or replace function app.quick_sale(p_market_id uuid, p_register text, p_lines jsonb, p_method text, p_tendered_cents integer, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_set public.vm_settings; l jsonb; it public.vm_quick_items; v_qty int; v_lines jsonb := '[]'; v_sum int := 0; v_taxable int := 0; v_people int := 0;
  v_tax int; v_sub int; v_total int; v_no text; v_id uuid; v_change int;
begin
  if not app.can(p_market_id, 'gate', 'edit') then raise exception 'You are not set up to work the gate or concessions here'; end if;
  if p_register not in ('gate','concessions') then raise exception 'Unknown register'; end if;
  if p_method not in ('cash','card','check','other') then raise exception 'Choose how they paid'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'Nothing to ring up'; end if;
  insert into public.vm_settings (market_id) values (p_market_id) on conflict do nothing;
  select * into v_set from public.vm_settings where market_id = p_market_id for update;
  for l in select * from jsonb_array_elements(p_lines) loop
    v_qty := least(greatest(coalesce((l ->> 'qty')::int, 1), 1), 200);
    select * into it from public.vm_quick_items where id = (l ->> 'item_id')::uuid and market_id = p_market_id and register = p_register and active;
    if not found then raise exception 'A button is out of date. Reload the page'; end if;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('item_id', it.id, 'label', it.label, 'kind', it.kind, 'qty', v_qty, 'unit_cents', it.price_cents));
    v_sum := v_sum + it.price_cents * v_qty;
    if it.taxable then v_taxable := v_taxable + it.price_cents * v_qty; end if;
    v_people := v_people + it.counts_people * v_qty;
  end loop;
  if v_set.quick_prices_include_tax then
    v_tax := v_taxable - round(v_taxable / (1 + v_set.sales_tax_pct / 100.0));
    v_sub := v_sum - v_tax; v_total := v_sum;
  else
    v_tax := round(v_taxable * v_set.sales_tax_pct / 100.0);
    v_sub := v_sum; v_total := v_sum + v_tax;
  end if;
  if p_method = 'cash' then
    if coalesce(p_tendered_cents, 0) < v_total then raise exception 'Cash given is less than the total'; end if;
    v_change := p_tendered_cents - v_total;
  end if;
  v_no := upper(left(p_register, 1)) || to_char(now() at time zone 'America/Chicago', 'YYMMDD') || '-' || lpad(v_set.next_quick_no::text, 4, '0');
  update public.vm_settings set next_quick_no = next_quick_no + 1 where market_id = p_market_id;
  insert into public.vm_quick_sales (market_id, register, sale_number, clerk_id, lines, people, subtotal_cents, tax_cents, total_cents, method, tendered_cents, change_cents, note)
    values (p_market_id, p_register, v_no, auth.uid(), v_lines, v_people, v_sub, v_tax, v_total, p_method, case when p_method = 'cash' then p_tendered_cents end, v_change, nullif(left(trim(p_note), 200), ''))
    returning id into v_id;
  update public.market_staff set user_id = auth.uid(), last_used_at = now() where market_id = p_market_id and email = lower(auth.jwt() ->> 'email');
  return jsonb_build_object('id', v_id, 'sale_number', v_no, 'subtotal_cents', v_sub, 'tax_cents', v_tax, 'total_cents', v_total, 'change_cents', v_change, 'people', v_people);
end $$;

create or replace function app.quick_void(p_sale_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.vm_quick_sales;
begin
  select * into s from public.vm_quick_sales where id = p_sale_id for update;
  if not found or not app.can(s.market_id, 'gate', 'manage') then raise exception 'Sale not found'; end if;
  if s.status = 'voided' then raise exception 'Already voided'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason for the void'; end if;
  update public.vm_quick_sales set status = 'voided', voided_at = now(), voided_by = auth.uid(), void_reason = left(trim(p_reason), 300) where id = s.id;
  perform app.log('quick_void', null, jsonb_build_object('market_id', s.market_id, 'sale', s.sale_number, 'total_cents', s.total_cents));
end $$;

create or replace function app.quick_settings(p_market_id uuid, p_include_tax boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.can(p_market_id, 'gate', 'manage') then raise exception 'You need Gate & concessions: Manage'; end if;
  insert into public.vm_settings (market_id) values (p_market_id) on conflict do nothing;
  update public.vm_settings set quick_prices_include_tax = p_include_tax where market_id = p_market_id;
end $$;

-- Gate staff read the tax rate and the tax-included switch.
drop policy "team: read settings" on public.vm_settings;
create policy "team: read settings" on public.vm_settings for select to authenticated
  using (app.can(market_id, 'checkout', 'view') or app.can(market_id, 'inventory', 'view') or app.can(market_id, 'holds', 'view') or app.can(market_id, 'gate', 'edit') or app.can(market_id, 'gate', 'view'));

do $$
declare r record; def text;
begin
  for r in select * from (values
    ('my_market_access', $a$'staffing','rewards']$a$, $b$'staffing','rewards','gate']$b$),
    ('owner_save_member', $a$'staffing','rewards')$a$, $b$'staffing','rewards','gate')$b$)
  ) as t(fn, old, new) loop
    select pg_get_functiondef(p.oid) into def from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname = r.fn;
    if def is null or position(r.old in def) = 0 then raise exception 'Text not found in app.%: %', r.fn, left(r.old, 40); end if;
    execute replace(def, r.old, r.new);
  end loop;
end $$;

revoke execute on function app.quick_sale(uuid, text, jsonb, text, integer, text), app.quick_void(uuid, text), app.quick_settings(uuid, boolean) from public, anon;
grant execute on function app.quick_sale(uuid, text, jsonb, text, integer, text), app.quick_void(uuid, text), app.quick_settings(uuid, boolean) to authenticated;
create function public.quick_sale(p_market_id uuid, p_register text, p_lines jsonb, p_method text, p_tendered_cents integer default null, p_note text default null) returns jsonb
  language sql security invoker set search_path = '' as $$ select app.quick_sale(p_market_id, p_register, p_lines, p_method, p_tendered_cents, p_note) $$;
create function public.quick_void(p_sale_id uuid, p_reason text) returns void language sql security invoker set search_path = '' as $$ select app.quick_void(p_sale_id, p_reason) $$;
create function public.quick_settings(p_market_id uuid, p_include_tax boolean) returns void language sql security invoker set search_path = '' as $$ select app.quick_settings(p_market_id, p_include_tax) $$;
revoke execute on function public.quick_sale(uuid, text, jsonb, text, integer, text), public.quick_void(uuid, text), public.quick_settings(uuid, boolean) from public, anon;
grant execute on function public.quick_sale(uuid, text, jsonb, text, integer, text), public.quick_void(uuid, text), public.quick_settings(uuid, boolean) to authenticated;
