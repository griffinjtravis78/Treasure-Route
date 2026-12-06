-- Market ERP, part 1: inventory with barcode tags, checkout (POS) that credits each vendor, and vendor settlements.
-- Tenant = Market. Sub-tenant = vendor: vendors add and tag their own items and see their own sales.
-- Two provisioning switches: 'inventory' (items and tags) and 'checkout' (sales, settlements, tax settings).

insert into public.features (key, name, description, status) values
  ('inventory', 'Inventory and item tags', 'Items for each vendor with prices and quantities, and printable barcode tags. Vendors can tag their own items.', 'admins'),
  ('checkout', 'Checkout and settlements', 'Scan tags at the counter, take payment, print receipts, and settle sales with vendors net of commission.', 'admins');

-- ---------- vendor codes and settings ----------
alter table public.vm_vendors add column if not exists vendor_code text check (vendor_code ~ '^[A-Z0-9]{1,8}$');
alter table public.vm_vendors add column if not exists next_item_no integer not null default 1;
create unique index if not exists vm_vendor_code_per_market on public.vm_vendors (market_id, vendor_code);

create or replace function app.vm_vendor_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.vendor_code is null then
    select 'V' || (coalesce(max(substring(vendor_code from 2)::int), 0) + 1) into new.vendor_code
    from public.vm_vendors where market_id = new.market_id and vendor_code ~ '^V[0-9]+$';
  end if;
  return new;
end $$;
create trigger vm_vendors_code before insert on public.vm_vendors for each row execute function app.vm_vendor_code();
do $$ declare r record;
begin
  for r in select distinct market_id from public.vm_vendors where vendor_code is null loop
    update public.vm_vendors v set vendor_code = 'V' || x.rn from (select id, row_number() over (order by created_at) rn from public.vm_vendors where market_id = r.market_id) x where v.id = x.id;
  end loop;
end $$;

create table public.vm_settings (
  market_id uuid primary key references public.markets(id) on delete cascade,
  sales_tax_pct numeric(6,3) not null default 0 check (sales_tax_pct between 0 and 20),
  default_commission_pct numeric(5,2) not null default 0 check (default_commission_pct between 0 and 100),
  receipt_note text check (char_length(receipt_note) <= 300),
  next_sale_no integer not null default 1
);

-- ---------- inventory ----------
create table public.vm_items (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets(id) on delete cascade,
  vendor_id uuid not null references public.vm_vendors(id) on delete cascade,
  sku text not null check (char_length(sku) <= 24),
  title text not null check (char_length(title) between 1 and 120),
  description text check (char_length(description) <= 1000),
  category text check (char_length(category) <= 60),
  price_cents integer not null check (price_cents >= 0),
  quantity integer not null default 1 check (quantity >= 0),
  consignment boolean not null default false,
  taxable boolean not null default true,
  status text not null default 'available' check (status in ('available','sold','removed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sold_at timestamptz,
  unique (market_id, sku)
);
create index on public.vm_items (market_id, vendor_id, status);

-- SKU = vendor code + running number, e.g. V12-0042. Set by the database so tags never collide.
create or replace function app.vm_item_sku() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v public.vm_vendors;
begin
  select * into v from public.vm_vendors where id = new.vendor_id for update;
  if v.market_id is distinct from new.market_id then raise exception 'That vendor belongs to a different Market'; end if;
  if tg_op = 'INSERT' then
    new.sku := v.vendor_code || '-' || lpad(v.next_item_no::text, 4, '0');
    update public.vm_vendors set next_item_no = next_item_no + 1 where id = v.id;
  else
    new.sku := old.sku; new.updated_at := now();
  end if;
  return new;
end $$;
create trigger vm_items_sku before insert or update on public.vm_items for each row execute function app.vm_item_sku();

-- ---------- sales ----------
create table public.vm_sales (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets(id) on delete cascade,
  sale_number text not null,
  sold_at timestamptz not null default now(),
  clerk_id uuid references public.profiles(id) on delete set null,
  subtotal_cents integer not null, tax_cents integer not null, total_cents integer not null,
  method text not null check (method in ('cash','card','check','other')),
  tendered_cents integer, change_cents integer,
  status text not null default 'completed' check (status in ('completed','voided')),
  voided_at timestamptz, voided_by uuid references public.profiles(id) on delete set null, void_reason text,
  note text check (char_length(note) <= 300),
  unique (market_id, sale_number)
);
create index on public.vm_sales (market_id, sold_at desc);

create table public.vm_settlements (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets(id) on delete cascade,
  period_from date not null, period_to date not null,
  vendor_count integer not null, gross_cents integer not null, commission_cents integer not null, net_cents integer not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.vm_sale_lines (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.vm_sales(id) on delete cascade,
  market_id uuid not null references public.markets(id) on delete cascade,
  item_id uuid references public.vm_items(id) on delete set null,
  vendor_id uuid references public.vm_vendors(id) on delete set null,
  description text not null,
  qty integer not null check (qty > 0),
  unit_cents integer not null check (unit_cents >= 0),
  discount_cents integer not null default 0 check (discount_cents >= 0),
  line_cents integer not null,
  taxable boolean not null,
  settlement_id uuid references public.vm_settlements(id) on delete set null
);
create index on public.vm_sale_lines (market_id, vendor_id, settlement_id);
create index on public.vm_sale_lines (sale_id);

-- Ledger: sales credits (vendor's share of their sales) and payouts (money the Market paid the vendor).
alter table public.vm_ledger drop constraint if exists vm_ledger_kind_check;
alter table public.vm_ledger add constraint vm_ledger_kind_check check (kind in ('rent','late_fee','other_charge','payment','credit','sales_credit','payout'));
alter table public.vm_ledger add column if not exists settlement_id uuid references public.vm_settlements(id) on delete set null;
create or replace view public.vm_balances with (security_invoker = true) as
  select l.market_id, l.vendor_id,
    sum(case when l.kind in ('rent','late_fee','other_charge','payout') then l.amount_cents else -l.amount_cents end)::integer as balance_cents,
    max(l.entry_on) filter (where l.kind = 'payment') as last_payment_on
  from public.vm_ledger l group by l.market_id, l.vendor_id;

-- ---------- access ----------
-- Managers (owner or admin) with the module on: everything. Staff (clerks): read items and settings, see their own sales.
-- Vendors (sub-tenants): manage their own available items, read their own sold items and sale lines.
alter table public.vm_items enable row level security;
alter table public.vm_sales enable row level security;
alter table public.vm_sale_lines enable row level security;
alter table public.vm_settings enable row level security;
alter table public.vm_settlements enable row level security;

create policy "managers: items" on public.vm_items for all to authenticated
  using (app.has_feature('inventory', market_id) and app.can_manage_market(market_id))
  with check (app.has_feature('inventory', market_id) and app.can_manage_market(market_id));
create policy "clerks read items" on public.vm_items for select to authenticated
  using (app.has_feature('checkout', market_id) and app.can_redeem_for(market_id));
create policy "vendors read own items" on public.vm_items for select to authenticated
  using (app.has_feature('inventory', market_id) and app.is_vendor_self(vendor_id));
create policy "vendors add own items" on public.vm_items for insert to authenticated
  with check (app.has_feature('inventory', market_id) and app.is_vendor_self(vendor_id) and status = 'available');
create policy "vendors edit own unsold items" on public.vm_items for update to authenticated
  using (app.has_feature('inventory', market_id) and app.is_vendor_self(vendor_id) and status = 'available')
  with check (app.has_feature('inventory', market_id) and app.is_vendor_self(vendor_id) and status in ('available','removed'));

create policy "managers: sales" on public.vm_sales for select to authenticated
  using (app.has_feature('checkout', market_id) and app.can_manage_market(market_id));
create policy "clerks: own sales" on public.vm_sales for select to authenticated
  using (app.has_feature('checkout', market_id) and clerk_id = auth.uid());
create policy "managers: sale lines" on public.vm_sale_lines for select to authenticated
  using (app.has_feature('checkout', market_id) and app.can_manage_market(market_id));
create policy "clerks: own sale lines" on public.vm_sale_lines for select to authenticated
  using (app.has_feature('checkout', market_id) and exists (select 1 from public.vm_sales s where s.id = sale_id and s.clerk_id = auth.uid()));
create policy "vendors: own sale lines" on public.vm_sale_lines for select to authenticated
  using (app.has_feature('checkout', market_id) and app.is_vendor_self(vendor_id));

create policy "managers: settings" on public.vm_settings for all to authenticated
  using (app.can_manage_market(market_id) and (app.has_feature('checkout', market_id) or app.has_feature('inventory', market_id)))
  with check (app.can_manage_market(market_id) and (app.has_feature('checkout', market_id) or app.has_feature('inventory', market_id)));
create policy "clerks read settings" on public.vm_settings for select to authenticated
  using (app.has_feature('checkout', market_id) and app.can_redeem_for(market_id));
create policy "managers: settlements" on public.vm_settlements for select to authenticated
  using (app.has_feature('checkout', market_id) and app.can_manage_market(market_id));

revoke all on public.vm_items, public.vm_sales, public.vm_sale_lines, public.vm_settings, public.vm_settlements from anon;
grant select, insert, update, delete on public.vm_items, public.vm_settings to authenticated;
grant select on public.vm_sales, public.vm_sale_lines, public.vm_settlements to authenticated;
grant select on public.vm_balances to authenticated;

-- Vendors may read the vendor list row for themselves only through this (code and name, not the Market's notes).
create or replace function app.my_vendor_records() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'market_id', v.market_id, 'name', v.name, 'vendor_code', v.vendor_code)), '[]')
  from public.vm_vendors v join public.storefronts s on s.id = v.storefront_id where s.owner_id = auth.uid()
$$;

-- ---------- checkout ----------
-- p_lines: [{ "item_id": uuid, "qty": 1, "discount_cents": 0 }] for tagged items, or
--          [{ "vendor_id": uuid|null, "description": "...", "unit_cents": 500, "qty": 1, "taxable": true }] for untagged items.
create or replace function app.pos_complete_sale(p_market_id uuid, p_lines jsonb, p_method text, p_tendered_cents integer, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_set public.vm_settings; v_sale uuid; v_no text; l jsonb; it public.vm_items; v_qty int; v_disc int; v_unit int; v_line int;
  v_sub int := 0; v_taxable int := 0; v_tax int; v_total int; v_vendor uuid; v_change int;
begin
  if not (app.has_feature('checkout', p_market_id) and app.can_redeem_for(p_market_id)) then raise exception 'You are not set up to ring sales for this Market'; end if;
  if p_method not in ('cash','card','check','other') then raise exception 'Choose how they paid'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'The cart is empty'; end if;
  insert into public.vm_settings (market_id) values (p_market_id) on conflict do nothing;
  select * into v_set from public.vm_settings where market_id = p_market_id for update;
  v_no := to_char(now() at time zone 'America/Chicago', 'YYMMDD') || '-' || lpad(v_set.next_sale_no::text, 4, '0');
  update public.vm_settings set next_sale_no = next_sale_no + 1 where market_id = p_market_id;
  insert into public.vm_sales (market_id, sale_number, clerk_id, subtotal_cents, tax_cents, total_cents, method, note)
    values (p_market_id, v_no, auth.uid(), 0, 0, 0, p_method, nullif(trim(p_note), '')) returning id into v_sale;
  for l in select * from jsonb_array_elements(p_lines) loop
    v_qty := greatest(coalesce((l->>'qty')::int, 1), 1);
    v_disc := greatest(coalesce((l->>'discount_cents')::int, 0), 0);
    if l->>'item_id' is not null then
      select * into it from public.vm_items where id = (l->>'item_id')::uuid and market_id = p_market_id for update;
      if not found then raise exception 'An item in the cart is not in this Market''s inventory'; end if;
      if it.status <> 'available' or it.quantity < v_qty then raise exception '% (%) is already sold or out of stock', it.title, it.sku; end if;
      v_unit := it.price_cents; v_vendor := it.vendor_id;
      v_line := greatest(v_unit * v_qty - v_disc, 0);
      update public.vm_items set quantity = quantity - v_qty, status = case when quantity - v_qty = 0 then 'sold' else status end,
        sold_at = case when quantity - v_qty = 0 then now() else sold_at end where id = it.id;
      insert into public.vm_sale_lines (sale_id, market_id, item_id, vendor_id, description, qty, unit_cents, discount_cents, line_cents, taxable)
        values (v_sale, p_market_id, it.id, v_vendor, it.sku || ' ' || it.title, v_qty, v_unit, v_disc, v_line, it.taxable);
      if it.taxable then v_taxable := v_taxable + v_line; end if;
    else
      v_unit := (l->>'unit_cents')::int; v_vendor := nullif(l->>'vendor_id', '')::uuid;
      if v_unit is null or v_unit < 0 then raise exception 'Enter a price for each item'; end if;
      if v_vendor is not null and (select market_id from public.vm_vendors where id = v_vendor) is distinct from p_market_id then raise exception 'That vendor belongs to a different Market'; end if;
      v_line := greatest(v_unit * v_qty - v_disc, 0);
      insert into public.vm_sale_lines (sale_id, market_id, vendor_id, description, qty, unit_cents, discount_cents, line_cents, taxable)
        values (v_sale, p_market_id, v_vendor, left(coalesce(nullif(trim(l->>'description'), ''), 'Item'), 120), v_qty, v_unit, v_disc, v_line, coalesce((l->>'taxable')::boolean, true));
      if coalesce((l->>'taxable')::boolean, true) then v_taxable := v_taxable + v_line; end if;
    end if;
    v_sub := v_sub + v_line;
  end loop;
  v_tax := round(v_taxable * v_set.sales_tax_pct / 100.0);
  v_total := v_sub + v_tax;
  if p_method = 'cash' then
    if coalesce(p_tendered_cents, 0) < v_total then raise exception 'Cash given is less than the total'; end if;
    v_change := p_tendered_cents - v_total;
  end if;
  update public.vm_sales set subtotal_cents = v_sub, tax_cents = v_tax, total_cents = v_total,
    tendered_cents = case when p_method = 'cash' then p_tendered_cents end, change_cents = v_change where id = v_sale;
  update public.market_staff set user_id = auth.uid(), last_used_at = now() where market_id = p_market_id and email = lower(auth.jwt() ->> 'email');
  return jsonb_build_object('id', v_sale, 'sale_number', v_no, 'subtotal_cents', v_sub, 'tax_cents', v_tax, 'total_cents', v_total, 'change_cents', v_change);
end $$;

-- Void a sale (owner or admin): items go back on the shelf. A sale already settled with vendors cannot be voided.
create or replace function app.pos_void_sale(p_sale_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.vm_sales; l record;
begin
  select * into s from public.vm_sales where id = p_sale_id for update;
  if not found or not (app.has_feature('checkout', s.market_id) and app.can_manage_market(s.market_id)) then raise exception 'Sale not found'; end if;
  if s.status = 'voided' then raise exception 'Already voided'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason for the void'; end if;
  if exists (select 1 from public.vm_sale_lines where sale_id = s.id and settlement_id is not null) then
    raise exception 'This sale is already settled with vendors. Record a refund as a credit or charge instead.'; end if;
  for l in select item_id, qty from public.vm_sale_lines where sale_id = s.id and item_id is not null loop
    update public.vm_items set quantity = quantity + l.qty, status = 'available', sold_at = null where id = l.item_id;
  end loop;
  update public.vm_sales set status = 'voided', voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason) where id = s.id;
  perform app.log('pos_void', null, jsonb_build_object('sale_id', s.id, 'sale_number', s.sale_number, 'total_cents', s.total_cents));
end $$;

-- ---------- settlements ----------
-- Preview or run a settlement: each vendor's unsettled sales in the period, less commission, credited to their account.
create or replace function app.vm_settlement_preview(p_market_id uuid, p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = '' as $$
  with lines as (
    select l.vendor_id, sum(l.line_cents)::int gross, count(*) n
    from public.vm_sale_lines l join public.vm_sales s on s.id = l.sale_id
    where l.market_id = p_market_id and s.status = 'completed' and l.settlement_id is null and l.vendor_id is not null
      and (s.sold_at at time zone 'America/Chicago')::date between p_from and p_to
    group by l.vendor_id),
  rate as (
    select l.vendor_id, coalesce((select a.commission_pct from public.vm_agreements a where a.vendor_id = l.vendor_id and a.status = 'active' order by a.start_on desc limit 1),
                                 (select default_commission_pct from public.vm_settings where market_id = p_market_id), 0) pct
    from lines l)
  select coalesce(jsonb_agg(jsonb_build_object('vendor_id', l.vendor_id, 'name', v.name, 'vendor_code', v.vendor_code, 'lines', l.n, 'gross_cents', l.gross,
    'commission_pct', r.pct, 'commission_cents', round(l.gross * r.pct / 100.0)::int, 'net_cents', l.gross - round(l.gross * r.pct / 100.0)::int) order by v.name), '[]')
  from lines l join rate r on r.vendor_id = l.vendor_id join public.vm_vendors v on v.id = l.vendor_id
  where app.has_feature('checkout', p_market_id) and app.can_manage_market(p_market_id)
$$;

create or replace function app.vm_settle(p_market_id uuid, p_from date, p_to date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_prev jsonb; r jsonb; v_id uuid; v_gross int := 0; v_comm int := 0; v_net int := 0;
begin
  if not (app.has_feature('checkout', p_market_id) and app.can_manage_market(p_market_id)) then raise exception 'Not allowed'; end if;
  if p_to < p_from then raise exception 'The period ends before it starts'; end if;
  if p_to >= (now() at time zone 'America/Chicago')::date then raise exception 'Settle periods that have ended (through yesterday at the latest)'; end if;
  v_prev := app.vm_settlement_preview(p_market_id, p_from, p_to);
  if jsonb_array_length(v_prev) = 0 then raise exception 'No unsettled vendor sales in that period'; end if;
  insert into public.vm_settlements (market_id, period_from, period_to, vendor_count, gross_cents, commission_cents, net_cents, created_by)
    values (p_market_id, p_from, p_to, jsonb_array_length(v_prev), 0, 0, 0, auth.uid()) returning id into v_id;
  for r in select * from jsonb_array_elements(v_prev) loop
    v_gross := v_gross + (r->>'gross_cents')::int; v_comm := v_comm + (r->>'commission_cents')::int; v_net := v_net + (r->>'net_cents')::int;
    if (r->>'net_cents')::int > 0 then
      insert into public.vm_ledger (market_id, vendor_id, entry_on, kind, amount_cents, memo, settlement_id, created_by)
        values (p_market_id, (r->>'vendor_id')::uuid, p_to, 'sales_credit', (r->>'net_cents')::int,
                'Sales ' || to_char(p_from, 'Mon DD') || '–' || to_char(p_to, 'Mon DD') || ': ' || to_char((r->>'gross_cents')::int / 100.0, 'FM$999,990.00')
                || ' less ' || (r->>'commission_pct') || '% commission', v_id, auth.uid());
    end if;
    update public.vm_sale_lines l set settlement_id = v_id from public.vm_sales s
      where s.id = l.sale_id and l.market_id = p_market_id and l.vendor_id = (r->>'vendor_id')::uuid and l.settlement_id is null
        and s.status = 'completed' and (s.sold_at at time zone 'America/Chicago')::date between p_from and p_to;
  end loop;
  update public.vm_settlements set gross_cents = v_gross, commission_cents = v_comm, net_cents = v_net where id = v_id;
  perform app.log('vm_settle', null, jsonb_build_object('market_id', p_market_id, 'settlement_id', v_id, 'net_cents', v_net));
  return jsonb_build_object('id', v_id, 'vendors', jsonb_array_length(v_prev), 'gross_cents', v_gross, 'commission_cents', v_comm, 'net_cents', v_net);
end $$;

-- ---------- grants ----------
revoke execute on function app.vm_vendor_code(), app.vm_item_sku() from public, anon, authenticated;
revoke execute on function app.my_vendor_records(), app.pos_complete_sale(uuid, jsonb, text, integer, text), app.pos_void_sale(uuid, text),
  app.vm_settlement_preview(uuid, date, date), app.vm_settle(uuid, date, date) from public, anon;
grant execute on function app.my_vendor_records(), app.pos_complete_sale(uuid, jsonb, text, integer, text), app.pos_void_sale(uuid, text),
  app.vm_settlement_preview(uuid, date, date), app.vm_settle(uuid, date, date) to authenticated;

create function public.my_vendor_records() returns jsonb language sql security invoker set search_path = '' as $$ select app.my_vendor_records() $$;
create function public.pos_complete_sale(p_market_id uuid, p_lines jsonb, p_method text, p_tendered_cents integer default null, p_note text default null) returns jsonb
  language sql security invoker set search_path = '' as $$ select app.pos_complete_sale(p_market_id, p_lines, p_method, p_tendered_cents, p_note) $$;
create function public.pos_void_sale(p_sale_id uuid, p_reason text) returns void language sql security invoker set search_path = '' as $$ select app.pos_void_sale(p_sale_id, p_reason) $$;
create function public.vm_settlement_preview(p_market_id uuid, p_from date, p_to date) returns jsonb language sql security invoker set search_path = '' as $$ select app.vm_settlement_preview(p_market_id, p_from, p_to) $$;
create function public.vm_settle(p_market_id uuid, p_from date, p_to date) returns jsonb language sql security invoker set search_path = '' as $$ select app.vm_settle(p_market_id, p_from, p_to) $$;
revoke execute on function public.my_vendor_records(), public.pos_complete_sale(uuid, jsonb, text, integer, text), public.pos_void_sale(uuid, text),
  public.vm_settlement_preview(uuid, date, date), public.vm_settle(uuid, date, date) from public, anon, authenticated;
grant execute on function public.my_vendor_records(), public.pos_complete_sale(uuid, jsonb, text, integer, text), public.pos_void_sale(uuid, text),
  public.vm_settlement_preview(uuid, date, date), public.vm_settle(uuid, date, date) to authenticated;

-- ---------- access fixes (applied after testing) ----------
-- Any vendor-related module turned on lets a Market's managers use its vendor list and ledger (inventory and checkout depend on them).
create or replace function app.vm_enabled(p_market_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.has_feature('vendor_mgmt', p_market_id) or app.has_feature('inventory', p_market_id) or app.has_feature('checkout', p_market_id)
$$;
-- Vendors see sale lines only from completed sales (they cannot read sale headers, so this runs with the database's permissions).
create or replace function app.sale_completed(p_sale_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select exists (select 1 from public.vm_sales where id = p_sale_id and status = 'completed') $$;
revoke execute on function app.vm_enabled(uuid), app.sale_completed(uuid) from public, anon;
grant execute on function app.vm_enabled(uuid), app.sale_completed(uuid) to authenticated;

drop policy "tenant managers with vendor management" on public.vm_vendors;
create policy "tenant managers with vendor modules" on public.vm_vendors for all to authenticated
  using (app.vm_enabled(market_id) and app.can_manage_market(market_id))
  with check (app.vm_enabled(market_id) and app.can_manage_market(market_id));
drop policy "tenant managers with vendor management" on public.vm_ledger;
create policy "tenant managers with vendor modules" on public.vm_ledger for all to authenticated
  using (app.vm_enabled(market_id) and app.can_manage_market(market_id))
  with check (app.vm_enabled(market_id) and app.can_manage_market(market_id));
drop policy "vendors read their own records" on public.vm_ledger;
create policy "vendors read their own records" on public.vm_ledger for select to authenticated
  using (app.vm_enabled(market_id) and app.is_vendor_self(vendor_id));
drop policy "vendors: own sale lines" on public.vm_sale_lines;
create policy "vendors: own sale lines" on public.vm_sale_lines for select to authenticated
  using (app.has_feature('checkout', market_id) and app.is_vendor_self(vendor_id) and app.sale_completed(sale_id));

-- Vendor codes and names for the register (clerks cannot read the vendor list itself).
create or replace function app.pos_vendor_list(p_market_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'vendor_code', vendor_code) order by vendor_code), '[]')
  from public.vm_vendors where market_id = p_market_id and status in ('active','applicant')
    and app.has_feature('checkout', p_market_id) and app.can_redeem_for(p_market_id)
$$;
revoke execute on function app.pos_vendor_list(uuid) from public, anon;
grant execute on function app.pos_vendor_list(uuid) to authenticated;
create function public.pos_vendor_list(p_market_id uuid) returns jsonb language sql security invoker set search_path = '' as $$ select app.pos_vendor_list(p_market_id) $$;
revoke execute on function public.pos_vendor_list(uuid) from public, anon, authenticated;
grant execute on function public.pos_vendor_list(uuid) to authenticated;

-- Pilot access also reaches a Market's staff logins (clerks use checkout).
create or replace function app.has_feature(p_key text, p_market_id uuid default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case f.status
      when 'on' then true
      when 'off' then false
      when 'admins' then app.is_admin()
      when 'pilot' then app.is_admin() or exists (
        select 1 from public.feature_grants g where g.feature_key = f.key and (
          g.user_id = auth.uid()
          or (p_market_id is not null and g.market_id = p_market_id)
          or (p_market_id is null and (g.market_id in (select id from public.markets where owner_id = auth.uid())
                                       or g.market_id in (select s.market_id from public.storefronts s where s.owner_id = auth.uid())
                                       or g.market_id in (select ms.market_id from public.market_staff ms where ms.email = lower(auth.jwt() ->> 'email'))))))
    end from public.features f where f.key = p_key), false)
$$;
