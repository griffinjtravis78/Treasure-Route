-- Estate intake and buy-outright (module 'intake').
-- A lot is everything that comes in from one seller or estate. Each item is bought outright (the Market owns it),
-- taken on consignment (the seller is paid when it sells), or declined.
-- Bought items are tagged to the Market's own "house" vendor record, which settlements skip.
-- Consigned items are tagged to a vendor record for the seller, with the agreed split, so the normal settlement pays them.
-- Paying a seller is Manage only and every payment is recorded. Seller ID numbers are never stored, only that ID was checked.

insert into public.features (key, name, description, status) values
  ('intake', 'Estate intake and buying', 'Log estate and walk-in lots, estimate and offer, pay sellers or take items on consignment, then tag everything into inventory and track profit.', 'admins');

alter table public.vm_vendors add column if not exists is_house boolean not null default false,
  add column if not exists commission_pct numeric(5,2) check (commission_pct between 0 and 100);
create unique index if not exists vm_vendors_one_house on public.vm_vendors (market_id) where is_house;
alter table public.vm_items add column if not exists cost_cents integer check (cost_cents >= 0),
  add column if not exists intake_lot_id uuid;

alter table public.vm_settings add column if not exists next_lot_no integer not null default 1;

create table public.vm_intake_lots (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets(id) on delete cascade,
  lot_number text not null,
  source text not null default 'walk_in' check (source in ('estate','walk_in','pickup','auction','other')),
  seller_name text not null check (char_length(seller_name) between 1 and 80),
  seller_phone text check (char_length(seller_phone) <= 30),
  seller_email text check (char_length(seller_email) <= 120),
  seller_address text check (char_length(seller_address) <= 200),
  id_checked boolean not null default false,
  id_type text check (char_length(id_type) <= 40),
  status text not null default 'open' check (status in ('open','offered','accepted','declined','tagged','closed')),
  consign_seller_pct numeric(5,2) not null default 60 check (consign_seller_pct between 0 and 100),
  consignor_vendor_id uuid references public.vm_vendors(id),
  pickup_on date,
  notes text check (char_length(notes) <= 1000),
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  unique (market_id, lot_number)
);
alter table public.vm_items add constraint vm_items_intake_lot_fk foreign key (intake_lot_id) references public.vm_intake_lots(id) on delete set null;
create table public.vm_intake_items (
  id uuid primary key default gen_random_uuid(),
  lot_id uuid not null references public.vm_intake_lots(id) on delete cascade,
  market_id uuid not null references public.markets(id) on delete cascade,
  description text not null check (char_length(description) between 1 and 120),
  category text check (char_length(category) <= 60),
  qty integer not null default 1 check (qty between 1 and 999),
  condition text check (condition in ('excellent','good','fair','poor')),
  est_low_cents integer check (est_low_cents >= 0),
  est_high_cents integer check (est_high_cents >= 0),
  deal text not null default 'buy' check (deal in ('buy','consign','decline')),
  offer_cents integer not null default 0 check (offer_cents >= 0),   -- what the Market pays for this line (buy only)
  price_cents integer check (price_cents >= 0),                     -- planned tag price for each one
  item_id uuid references public.vm_items(id) on delete set null,
  created_at timestamptz not null default now()
);
create table public.vm_intake_payments (
  id uuid primary key default gen_random_uuid(),
  lot_id uuid not null references public.vm_intake_lots(id) on delete cascade,
  market_id uuid not null references public.markets(id) on delete cascade,
  amount_cents integer not null check (amount_cents > 0),
  method text not null check (method in ('cash','check','card','other')),
  check_number text check (char_length(check_number) <= 20),
  paid_at timestamptz not null default now(),
  paid_by uuid references auth.users(id),
  note text check (char_length(note) <= 200)
);
create index on public.vm_intake_lots (market_id, created_at desc);
create index on public.vm_intake_items (lot_id);
create index on public.vm_intake_payments (lot_id);
create index on public.vm_items (intake_lot_id);

create or replace function app.vm_lot_same_market() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select market_id from public.vm_intake_lots where id = new.lot_id) is distinct from new.market_id then raise exception 'That lot belongs to a different Market'; end if;
  return new;
end $$;
create trigger vm_intake_items_same_market before insert or update on public.vm_intake_items for each row execute function app.vm_lot_same_market();

-- Lot numbers come from the Market's counter.
create or replace function app.vm_lot_number() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  insert into public.vm_settings (market_id) values (new.market_id) on conflict do nothing;
  update public.vm_settings set next_lot_no = next_lot_no + 1 where market_id = new.market_id returning next_lot_no - 1 into n;
  new.lot_number := 'L-' || lpad(n::text, 4, '0');
  return new;
end $$;
create trigger vm_intake_lots_number before insert on public.vm_intake_lots for each row execute function app.vm_lot_number();

alter table public.vm_intake_lots enable row level security;
alter table public.vm_intake_items enable row level security;
alter table public.vm_intake_payments enable row level security;
revoke all on public.vm_intake_lots, public.vm_intake_items, public.vm_intake_payments from anon;
grant select, insert, update, delete on public.vm_intake_lots, public.vm_intake_items to authenticated;
grant select on public.vm_intake_payments to authenticated;
create policy "team: read lots" on public.vm_intake_lots for select to authenticated using (app.can(market_id, 'intake', 'view'));
create policy "team: add lots" on public.vm_intake_lots for insert to authenticated with check (app.can(market_id, 'intake', 'edit'));
create policy "team: edit lots" on public.vm_intake_lots for update to authenticated using (app.can(market_id, 'intake', 'edit')) with check (app.can(market_id, 'intake', 'edit'));
create policy "team: delete lots" on public.vm_intake_lots for delete to authenticated
  using (app.can(market_id, 'intake', 'manage') and not exists (select 1 from public.vm_intake_payments p where p.lot_id = vm_intake_lots.id));
create policy "team: read lot items" on public.vm_intake_items for select to authenticated using (app.can(market_id, 'intake', 'view'));
create policy "team: lot items" on public.vm_intake_items for all to authenticated
  using (app.can(market_id, 'intake', 'edit') and item_id is null) with check (app.can(market_id, 'intake', 'edit'));
create policy "team: read seller payments" on public.vm_intake_payments for select to authenticated using (app.can(market_id, 'intake', 'view'));

-- Paying the seller for bought items: Manage only.
create or replace function app.intake_pay(p_lot_id uuid, p_amount_cents integer, p_method text, p_check_number text, p_id_checked boolean, p_id_type text, p_note text) returns integer
language plpgsql security definer set search_path = '' as $$
declare l public.vm_intake_lots; v_offer int; v_paid int;
begin
  select * into l from public.vm_intake_lots where id = p_lot_id for update;
  if not found or not app.can(l.market_id, 'intake', 'manage') then raise exception 'Only someone with Estate intake: Manage can pay sellers'; end if;
  if coalesce(p_amount_cents, 0) <= 0 then raise exception 'Enter the amount paid'; end if;
  if p_method not in ('cash','check','card','other') then raise exception 'Choose how you paid'; end if;
  if not coalesce(p_id_checked, false) and not l.id_checked then raise exception 'Check the seller''s photo ID before paying, and tick the box'; end if;
  select coalesce(sum(offer_cents), 0) into v_offer from public.vm_intake_items where lot_id = l.id and deal = 'buy';
  select coalesce(sum(amount_cents), 0) into v_paid from public.vm_intake_payments where lot_id = l.id;
  if v_paid + p_amount_cents > v_offer then raise exception 'That is more than the $% offered for bought items', to_char((v_offer - v_paid) / 100.0, 'FM999,990.00'); end if;
  insert into public.vm_intake_payments (lot_id, market_id, amount_cents, method, check_number, paid_by, note)
    values (l.id, l.market_id, p_amount_cents, p_method, nullif(trim(p_check_number), ''), auth.uid(), nullif(left(trim(p_note), 200), ''));
  update public.vm_intake_lots set id_checked = true, id_type = coalesce(nullif(left(trim(p_id_type), 40), ''), id_type), status = case when status in ('open','offered') then 'accepted' else status end where id = l.id;
  perform app.log('intake_paid', null, jsonb_build_object('market_id', l.market_id, 'lot', l.lot_number, 'amount_cents', p_amount_cents, 'method', p_method));
  return v_offer - v_paid - p_amount_cents;
end $$;

-- Put the lot's items on the floor: bought ones under the Market's house vendor (cost = offer), consigned ones under a vendor record for the seller.
create or replace function app.intake_tag(p_lot_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l public.vm_intake_lots; it record; v_house uuid; v_cons uuid; v_item uuid; v_n int := 0; v_q int; v_mname text;
begin
  select * into l from public.vm_intake_lots where id = p_lot_id for update;
  if not found or not app.can(l.market_id, 'intake', 'edit') then raise exception 'Lot not found'; end if;
  if l.status = 'declined' then raise exception 'This lot was declined'; end if;
  if exists (select 1 from public.vm_intake_items where lot_id = l.id and deal <> 'decline' and item_id is null and price_cents is null) then
    raise exception 'Give every item you are keeping a tag price first'; end if;
  if exists (select 1 from public.vm_intake_items where lot_id = l.id and deal = 'buy' and item_id is null)
     and (select coalesce(sum(amount_cents), 0) from public.vm_intake_payments where lot_id = l.id) < (select coalesce(sum(offer_cents), 0) from public.vm_intake_items where lot_id = l.id and deal = 'buy') then
    raise exception 'Pay the seller for the bought items before tagging them'; end if;
  select name into v_mname from public.markets where id = l.market_id;
  for it in select * from public.vm_intake_items where lot_id = l.id and deal <> 'decline' and item_id is null loop
    if it.deal = 'buy' then
      if v_house is null then
        select id into v_house from public.vm_vendors where market_id = l.market_id and is_house;
        if v_house is null then
          insert into public.vm_vendors (market_id, name, status, is_house, notes) values (l.market_id, left(v_mname, 70) || ' (house)', 'active', true, 'The Market''s own stock: items it bought outright. Left out of vendor settlements.')
            returning id into v_house;
        end if;
      end if;
    else
      if v_cons is null then
        v_cons := l.consignor_vendor_id;
        if v_cons is null then
          insert into public.vm_vendors (market_id, name, email, phone, status, commission_pct, notes)
            values (l.market_id, left(l.seller_name, 80), l.seller_email, l.seller_phone, 'active', 100 - l.consign_seller_pct, 'Consignor from intake lot ' || l.lot_number)
            returning id into v_cons;
          update public.vm_intake_lots set consignor_vendor_id = v_cons where id = l.id;
        end if;
      end if;
    end if;
    insert into public.vm_items (market_id, vendor_id, title, category, price_cents, quantity, consignment, cost_cents, intake_lot_id, description)
      values (l.market_id, case when it.deal = 'buy' then v_house else v_cons end, it.description, it.category, it.price_cents, it.qty, it.deal = 'consign',
              case when it.deal = 'buy' then round(it.offer_cents / it.qty::numeric)::int end, l.id, 'From lot ' || l.lot_number)
      returning id into v_item;
    update public.vm_intake_items set item_id = v_item where id = it.id;
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'Nothing left to tag in this lot'; end if;
  update public.vm_intake_lots set status = 'tagged' where id = l.id;
  return jsonb_build_object('tagged', v_n, 'house_vendor_id', v_house, 'consignor_vendor_id', v_cons);
end $$;

-- Profit on a lot: cost paid, what its items sold for, and what is still on the floor at tag price.
create or replace function app.intake_lot_results(p_market_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('lot_id', l.id,
    'paid_cents', (select coalesce(sum(amount_cents), 0) from public.vm_intake_payments p where p.lot_id = l.id),
    'sold_cents', (select coalesce(sum(sl.line_cents), 0) from public.vm_sale_lines sl join public.vm_sales s on s.id = sl.sale_id join public.vm_items i on i.id = sl.item_id
                   where i.intake_lot_id = l.id and s.status = 'completed'),
    'sold_house_cents', (select coalesce(sum(sl.line_cents), 0) from public.vm_sale_lines sl join public.vm_sales s on s.id = sl.sale_id join public.vm_items i on i.id = sl.item_id
                   where i.intake_lot_id = l.id and s.status = 'completed' and not i.consignment),
    'on_floor_cents', (select coalesce(sum(i.price_cents * i.quantity), 0) from public.vm_items i where i.intake_lot_id = l.id and i.status in ('available','on_hold')),
    'items_left', (select coalesce(sum(i.quantity), 0) from public.vm_items i where i.intake_lot_id = l.id and i.status in ('available','on_hold')))), '[]')
  from public.vm_intake_lots l where l.market_id = p_market_id and app.can(p_market_id, 'intake', 'view')
$$;

-- Settlements skip the house vendor and honor a consignor's own split.
do $$
declare r record; def text;
begin
  for r in select * from (values
    ('vm_settlement_preview', $a$and l.settlement_id is null and l.vendor_id is not null$a$,
      $b$and l.settlement_id is null and l.vendor_id is not null and not coalesce((select v2.is_house from public.vm_vendors v2 where v2.id = l.vendor_id), false)$b$),
    ('vm_settlement_preview', $a$(select default_commission_pct from public.vm_settings where market_id = p_market_id), 0) pct$a$,
      $b$(select v3.commission_pct from public.vm_vendors v3 where v3.id = l.vendor_id), (select default_commission_pct from public.vm_settings where market_id = p_market_id), 0) pct$b$),
    ('my_market_access', $a$'rewards','gate']$a$, $b$'rewards','gate','intake']$b$),
    ('owner_save_member', $a$'rewards','gate')$a$, $b$'rewards','gate','intake')$b$)
  ) as t(fn, old, new) loop
    select pg_get_functiondef(p.oid) into def from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname = r.fn;
    if def is null or position(r.old in def) = 0 then raise exception 'Text not found in app.%: %', r.fn, left(r.old, 40); end if;
    execute replace(def, r.old, r.new);
  end loop;
end $$;

-- Intake staff can see vendor names (for the consignor) like other floor modules.
drop policy "team: read vendors" on public.vm_vendors;
create policy "team: read vendors" on public.vm_vendors for select to authenticated
  using (app.can(market_id, 'vendor_mgmt', 'view') or app.can(market_id, 'inventory', 'view') or app.can(market_id, 'audits', 'view') or app.can(market_id, 'intake', 'view'));

revoke execute on function app.vm_lot_same_market(), app.vm_lot_number(), app.intake_pay(uuid, integer, text, text, boolean, text, text), app.intake_tag(uuid), app.intake_lot_results(uuid) from public, anon;
grant execute on function app.intake_pay(uuid, integer, text, text, boolean, text, text), app.intake_tag(uuid), app.intake_lot_results(uuid) to authenticated;
create function public.intake_pay(p_lot_id uuid, p_amount_cents integer, p_method text, p_check_number text default null, p_id_checked boolean default false, p_id_type text default null, p_note text default null)
  returns integer language sql security invoker set search_path = '' as $$ select app.intake_pay(p_lot_id, p_amount_cents, p_method, p_check_number, p_id_checked, p_id_type, p_note) $$;
create function public.intake_tag(p_lot_id uuid) returns jsonb language sql security invoker set search_path = '' as $$ select app.intake_tag(p_lot_id) $$;
create function public.intake_lot_results(p_market_id uuid) returns jsonb language sql security invoker set search_path = '' as $$ select app.intake_lot_results(p_market_id) $$;
revoke execute on function public.intake_pay(uuid, integer, text, text, boolean, text, text), public.intake_tag(uuid), public.intake_lot_results(uuid) from public, anon;
grant execute on function public.intake_pay(uuid, integer, text, text, boolean, text, text), public.intake_tag(uuid), public.intake_lot_results(uuid) to authenticated;
