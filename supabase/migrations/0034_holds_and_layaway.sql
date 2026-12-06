-- Holds and layaway. A hold sets tagged items aside for a few days; a layaway takes a deposit and payments over weeks.
-- Held items leave the floor (checkout cannot ring them). When the balance is paid the hold becomes an ordinary sale,
-- so sales tax, vendor sale credits and settlements work exactly as they do at the counter.

insert into public.features (key, name, description, status) values
  ('holds', 'Holds and layaway', 'Set items aside for a customer, take a deposit and payments, and turn the hold into a sale when it is paid off.', 'admins');

alter table public.vm_items drop constraint if exists vm_items_status_check;
alter table public.vm_items add constraint vm_items_status_check check (status in ('available','on_hold','sold','removed'));

alter table public.vm_settings
  add column if not exists hold_days integer not null default 3 check (hold_days between 1 and 30),
  add column if not exists layaway_days integer not null default 60 check (layaway_days between 7 and 365),
  add column if not exists layaway_min_deposit_pct numeric(5,2) not null default 20 check (layaway_min_deposit_pct between 0 and 100),
  add column if not exists layaway_fee_cents integer not null default 0 check (layaway_fee_cents between 0 and 10000),
  add column if not exists layaway_policy text check (char_length(layaway_policy) <= 600),
  add column if not exists next_hold_no integer not null default 1;

create table public.vm_holds (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets(id) on delete cascade,
  hold_number text not null,
  kind text not null check (kind in ('hold','layaway')),
  customer_name text not null check (char_length(customer_name) between 1 and 80),
  customer_phone text check (char_length(customer_phone) <= 30),
  customer_email text check (char_length(customer_email) <= 120),
  status text not null default 'open' check (status in ('open','completed','canceled')),
  subtotal_cents integer not null,
  tax_cents integer not null,
  fee_cents integer not null default 0,
  total_cents integer not null,
  due_on date not null,
  note text check (char_length(note) <= 300),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  closed_by uuid references auth.users(id),
  close_reason text check (char_length(close_reason) <= 300),
  sale_id uuid references public.vm_sales(id),
  unique (market_id, hold_number)
);
create table public.vm_hold_items (
  id uuid primary key default gen_random_uuid(),
  hold_id uuid not null references public.vm_holds(id) on delete cascade,
  market_id uuid not null references public.markets(id) on delete cascade,
  item_id uuid not null references public.vm_items(id),
  vendor_id uuid references public.vm_vendors(id),
  description text not null,
  qty integer not null check (qty > 0),
  unit_cents integer not null check (unit_cents >= 0),
  taxable boolean not null default true
);
create table public.vm_hold_payments (
  id uuid primary key default gen_random_uuid(),
  hold_id uuid not null references public.vm_holds(id) on delete cascade,
  market_id uuid not null references public.markets(id) on delete cascade,
  amount_cents integer not null check (amount_cents <> 0),
  method text not null check (method in ('cash','card','check','other','refund')),
  paid_at timestamptz not null default now(),
  taken_by uuid references auth.users(id),
  note text check (char_length(note) <= 200)
);
create index on public.vm_holds (market_id, status, due_on);
create index on public.vm_hold_items (hold_id);
create index on public.vm_hold_items (item_id);
create index on public.vm_hold_payments (hold_id);

alter table public.vm_holds enable row level security;
alter table public.vm_hold_items enable row level security;
alter table public.vm_hold_payments enable row level security;
-- Read with Holds: View. All changes go through the functions below.
create policy "team: read holds" on public.vm_holds for select to authenticated using (app.can(market_id, 'holds', 'view'));
create policy "team: read hold items" on public.vm_hold_items for select to authenticated using (app.can(market_id, 'holds', 'view'));
create policy "team: read hold payments" on public.vm_hold_payments for select to authenticated using (app.can(market_id, 'holds', 'view'));
revoke all on public.vm_holds, public.vm_hold_items, public.vm_hold_payments from anon;
grant select on public.vm_holds, public.vm_hold_items, public.vm_hold_payments to authenticated;

create or replace function app.hold_paid(p_hold_id uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(amount_cents), 0)::int from public.vm_hold_payments where hold_id = p_hold_id
$$;

-- Set items aside. p_items: [{"item_id": "...", "qty": 1}]. A layaway needs the Market's minimum deposit.
create or replace function app.hold_create(p_market_id uuid, p_kind text, p_customer jsonb, p_items jsonb,
  p_deposit_cents integer, p_method text, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_set public.vm_settings; v_hold uuid; v_no text; l jsonb; it public.vm_items; v_qty int;
  v_sub int := 0; v_taxable int := 0; v_tax int; v_fee int; v_total int; v_min int;
begin
  if not app.can(p_market_id, 'holds', 'edit') then raise exception 'You are not set up to take holds for this Market'; end if;
  if p_kind not in ('hold','layaway') then raise exception 'Choose hold or layaway'; end if;
  if coalesce(trim(p_customer ->> 'name'), '') = '' then raise exception 'Enter the customer''s name'; end if;
  if coalesce(trim(p_customer ->> 'phone'), '') = '' and coalesce(trim(p_customer ->> 'email'), '') = '' then raise exception 'Enter a phone number or email so you can reach the customer'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Add at least one item'; end if;
  insert into public.vm_settings (market_id) values (p_market_id) on conflict do nothing;
  select * into v_set from public.vm_settings where market_id = p_market_id for update;
  v_no := 'H-' || lpad(v_set.next_hold_no::text, 4, '0');
  update public.vm_settings set next_hold_no = next_hold_no + 1 where market_id = p_market_id;
  insert into public.vm_holds (market_id, hold_number, kind, customer_name, customer_phone, customer_email, subtotal_cents, tax_cents, total_cents, due_on, note, created_by)
    values (p_market_id, v_no, p_kind, left(trim(p_customer ->> 'name'), 80), nullif(left(trim(p_customer ->> 'phone'), 30), ''), nullif(left(lower(trim(p_customer ->> 'email')), 120), ''),
      0, 0, 0, current_date + case when p_kind = 'hold' then v_set.hold_days else v_set.layaway_days end, nullif(left(trim(p_note), 300), ''), auth.uid())
    returning id into v_hold;
  for l in select * from jsonb_array_elements(p_items) loop
    v_qty := greatest(coalesce((l ->> 'qty')::int, 1), 1);
    select * into it from public.vm_items where id = (l ->> 'item_id')::uuid and market_id = p_market_id for update;
    if not found then raise exception 'An item is not in this Market''s inventory'; end if;
    if it.status <> 'available' or it.quantity < v_qty then raise exception '% (%) is not available', it.title, it.sku; end if;
    update public.vm_items set quantity = quantity - v_qty, status = case when quantity - v_qty = 0 then 'on_hold' else status end where id = it.id;
    insert into public.vm_hold_items (hold_id, market_id, item_id, vendor_id, description, qty, unit_cents, taxable)
      values (v_hold, p_market_id, it.id, it.vendor_id, it.sku || ' ' || it.title, v_qty, it.price_cents, it.taxable);
    v_sub := v_sub + it.price_cents * v_qty;
    if it.taxable then v_taxable := v_taxable + it.price_cents * v_qty; end if;
  end loop;
  v_tax := round(v_taxable * v_set.sales_tax_pct / 100.0);
  v_fee := case when p_kind = 'layaway' then v_set.layaway_fee_cents else 0 end;
  v_total := v_sub + v_tax + v_fee;
  update public.vm_holds set subtotal_cents = v_sub, tax_cents = v_tax, fee_cents = v_fee, total_cents = v_total where id = v_hold;
  if p_kind = 'layaway' then
    v_min := ceil(v_total * v_set.layaway_min_deposit_pct / 100.0);
    if coalesce(p_deposit_cents, 0) < v_min then raise exception 'A layaway needs a deposit of at least $%', to_char(v_min / 100.0, 'FM999990.00'); end if;
  end if;
  if coalesce(p_deposit_cents, 0) > v_total then raise exception 'The deposit is more than the total'; end if;
  if coalesce(p_deposit_cents, 0) > 0 then
    if p_method not in ('cash','card','check','other') then raise exception 'Choose how they paid the deposit'; end if;
    insert into public.vm_hold_payments (hold_id, market_id, amount_cents, method, taken_by, note) values (v_hold, p_market_id, p_deposit_cents, p_method, auth.uid(), 'Deposit');
  end if;
  perform app.log('hold_created', null, jsonb_build_object('market_id', p_market_id, 'hold', v_no, 'kind', p_kind, 'total_cents', v_total));
  return jsonb_build_object('id', v_hold, 'hold_number', v_no, 'total_cents', v_total, 'paid_cents', coalesce(p_deposit_cents, 0), 'due_on', current_date + case when p_kind = 'hold' then v_set.hold_days else v_set.layaway_days end);
end $$;

create or replace function app.hold_pay(p_hold_id uuid, p_amount_cents integer, p_method text) returns integer
language plpgsql security definer set search_path = '' as $$
declare h public.vm_holds; v_paid int;
begin
  select * into h from public.vm_holds where id = p_hold_id for update;
  if not found or not app.can(h.market_id, 'holds', 'edit') then raise exception 'Hold not found'; end if;
  if h.status <> 'open' then raise exception 'This hold is already closed'; end if;
  if coalesce(p_amount_cents, 0) <= 0 then raise exception 'Enter the payment amount'; end if;
  if p_method not in ('cash','card','check','other') then raise exception 'Choose how they paid'; end if;
  v_paid := app.hold_paid(h.id);
  if v_paid + p_amount_cents > h.total_cents then raise exception 'That is more than the balance of $%', to_char((h.total_cents - v_paid) / 100.0, 'FM999990.00'); end if;
  insert into public.vm_hold_payments (hold_id, market_id, amount_cents, method, taken_by) values (h.id, h.market_id, p_amount_cents, p_method, auth.uid());
  return h.total_cents - v_paid - p_amount_cents;
end $$;

-- Paid off: give the items back to inventory for an instant and ring them as one checkout sale.
create or replace function app.hold_complete(p_hold_id uuid, p_final_cents integer, p_method text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare h public.vm_holds; v_paid int; v_lines jsonb; v_sale jsonb; v_methods int;
begin
  select * into h from public.vm_holds where id = p_hold_id for update;
  if not found or not app.can(h.market_id, 'holds', 'edit') then raise exception 'Hold not found'; end if;
  if not app.can(h.market_id, 'checkout', 'edit') then raise exception 'Finishing a hold rings a sale, so you also need Checkout: Edit'; end if;
  if h.status <> 'open' then raise exception 'This hold is already closed'; end if;
  v_paid := app.hold_paid(h.id);
  if coalesce(p_final_cents, 0) > 0 then
    if p_method not in ('cash','card','check','other') then raise exception 'Choose how they paid'; end if;
    insert into public.vm_hold_payments (hold_id, market_id, amount_cents, method, taken_by, note) values (h.id, h.market_id, p_final_cents, p_method, auth.uid(), 'Final payment');
    v_paid := v_paid + p_final_cents;
  end if;
  if v_paid < h.total_cents then raise exception 'There is still $% to pay', to_char((h.total_cents - v_paid) / 100.0, 'FM999990.00'); end if;
  -- put the held quantity back so checkout can sell it
  update public.vm_items i set quantity = i.quantity + hi.qty, status = 'available'
    from public.vm_hold_items hi where hi.hold_id = h.id and hi.item_id = i.id;
  select jsonb_agg(jsonb_build_object('item_id', item_id, 'qty', qty)) into v_lines from public.vm_hold_items where hold_id = h.id;
  if h.fee_cents > 0 then
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('description', 'Layaway fee', 'unit_cents', h.fee_cents, 'qty', 1, 'taxable', false));
  end if;
  select count(distinct method) into v_methods from public.vm_hold_payments where hold_id = h.id;
  v_sale := app.pos_complete_sale(h.market_id, v_lines,
    case when v_methods = 1 then (select method from public.vm_hold_payments where hold_id = h.id limit 1) else 'other' end,
    null, initcap(h.kind) || ' ' || h.hold_number || ' for ' || h.customer_name);
  update public.vm_holds set status = 'completed', closed_at = now(), closed_by = auth.uid(), sale_id = (v_sale ->> 'id')::uuid where id = h.id;
  return v_sale || jsonb_build_object('hold_number', h.hold_number);
end $$;

-- Cancel (customer changed their mind, or the due date passed). Items go back on the floor. Refunds need Manage.
create or replace function app.hold_cancel(p_hold_id uuid, p_refund_cents integer, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare h public.vm_holds; v_paid int;
begin
  select * into h from public.vm_holds where id = p_hold_id for update;
  if not found or not app.can(h.market_id, 'holds', 'edit') then raise exception 'Hold not found'; end if;
  if h.status <> 'open' then raise exception 'This hold is already closed'; end if;
  v_paid := app.hold_paid(h.id);
  if v_paid > 0 and not app.can(h.market_id, 'holds', 'manage') then raise exception 'This hold has payments on it. Ask someone with Holds: Manage to cancel it and decide on a refund'; end if;
  if coalesce(p_refund_cents, 0) < 0 or coalesce(p_refund_cents, 0) > v_paid then raise exception 'The refund must be between $0 and $%', to_char(v_paid / 100.0, 'FM999990.00'); end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Say why the hold is being canceled'; end if;
  if coalesce(p_refund_cents, 0) > 0 then
    insert into public.vm_hold_payments (hold_id, market_id, amount_cents, method, taken_by, note) values (h.id, h.market_id, -p_refund_cents, 'refund', auth.uid(), 'Refund on cancel');
  end if;
  update public.vm_items i set quantity = i.quantity + hi.qty, status = case when i.status = 'on_hold' then 'available' else i.status end
    from public.vm_hold_items hi where hi.hold_id = h.id and hi.item_id = i.id;
  update public.vm_holds set status = 'canceled', closed_at = now(), closed_by = auth.uid(), close_reason = left(trim(p_reason), 300) where id = h.id;
  perform app.log('hold_canceled', null, jsonb_build_object('market_id', h.market_id, 'hold', h.hold_number, 'refund_cents', coalesce(p_refund_cents, 0), 'kept_cents', v_paid - coalesce(p_refund_cents, 0)));
end $$;

-- Add 'holds' to the module lists inside the team and access functions, and make checkout's message mention holds.
do $$
declare r record; def text;
begin
  for r in select * from (values
    ('my_market_access', $a$'checkout','floor_plan']$a$, $b$'checkout','floor_plan','holds']$b$),
    ('owner_save_member', $a$('redeem','games','vendor_mgmt','inventory','checkout','floor_plan')$a$, $b$('redeem','games','vendor_mgmt','inventory','checkout','floor_plan','holds')$b$),
    ('pos_complete_sale', $a$is already sold or out of stock$a$, $b$is sold, on hold or out of stock$b$)
  ) as t(fn, old, new) loop
    select pg_get_functiondef(p.oid) into def from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname = r.fn;
    if def is null or position(r.old in def) = 0 then raise exception 'Text not found in app.%', r.fn; end if;
    execute replace(def, r.old, r.new);
  end loop;
end $$;

revoke execute on function app.hold_paid(uuid), app.hold_create(uuid, text, jsonb, jsonb, integer, text, text), app.hold_pay(uuid, integer, text),
  app.hold_complete(uuid, integer, text), app.hold_cancel(uuid, integer, text) from public, anon;
grant execute on function app.hold_paid(uuid), app.hold_create(uuid, text, jsonb, jsonb, integer, text, text), app.hold_pay(uuid, integer, text),
  app.hold_complete(uuid, integer, text), app.hold_cancel(uuid, integer, text) to authenticated;

create function public.hold_create(p_market_id uuid, p_kind text, p_customer jsonb, p_items jsonb, p_deposit_cents integer default 0, p_method text default null, p_note text default null)
  returns jsonb language sql security invoker set search_path = '' as $$ select app.hold_create(p_market_id, p_kind, p_customer, p_items, p_deposit_cents, p_method, p_note) $$;
create function public.hold_pay(p_hold_id uuid, p_amount_cents integer, p_method text)
  returns integer language sql security invoker set search_path = '' as $$ select app.hold_pay(p_hold_id, p_amount_cents, p_method) $$;
create function public.hold_complete(p_hold_id uuid, p_final_cents integer default 0, p_method text default null)
  returns jsonb language sql security invoker set search_path = '' as $$ select app.hold_complete(p_hold_id, p_final_cents, p_method) $$;
create function public.hold_cancel(p_hold_id uuid, p_refund_cents integer, p_reason text)
  returns void language sql security invoker set search_path = '' as $$ select app.hold_cancel(p_hold_id, p_refund_cents, p_reason) $$;
revoke execute on function public.hold_create(uuid, text, jsonb, jsonb, integer, text, text), public.hold_pay(uuid, integer, text),
  public.hold_complete(uuid, integer, text), public.hold_cancel(uuid, integer, text) from public, anon;
grant execute on function public.hold_create(uuid, text, jsonb, jsonb, integer, text, text), public.hold_pay(uuid, integer, text),
  public.hold_complete(uuid, integer, text), public.hold_cancel(uuid, integer, text) to authenticated;
