-- Sales flow through to vendors and Storefronts.
-- 1. A Storefront listing can be linked to a tagged item; when that item sells or is taken off the floor, the listing comes down.
-- 2. Owners and vendors can see sales waiting for the next settlement (pending gross, commission and net).
-- 3. Vendors get a list of their own sold items.

alter table public.products add column if not exists item_id uuid references public.vm_items(id) on delete set null;
create unique index if not exists products_item_id_key on public.products (item_id) where item_id is not null;

-- A listing may link only to an item that belongs to the vendor record tied to this Storefront.
create or replace function app.products_check_item() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.item_id is not null and not exists (
    select 1 from public.vm_items i join public.vm_vendors v on v.id = i.vendor_id
    where i.id = new.item_id and v.storefront_id = new.storefront_id and i.status = 'available') then
    raise exception 'That tag is not one of your items on the floor';
  end if;
  return new;
end $$;
drop trigger if exists products_check_item on public.products;
create trigger products_check_item before insert or update of item_id, storefront_id on public.products
  for each row execute function app.products_check_item();

-- When a tagged item sells or is removed, take its Storefront listing down.
create or replace function app.items_unlist_sold() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status in ('sold', 'removed') and old.status is distinct from new.status then
    delete from public.products where item_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists items_unlist_sold on public.vm_items;
create trigger items_unlist_sold after update of status on public.vm_items
  for each row execute function app.items_unlist_sold();

-- Sales not yet settled, per vendor. Owners and managers see every vendor; a vendor sees only their own.
create or replace function app.vm_pending_sales(p_market_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  with lines as (
    select l.vendor_id, sum(l.line_cents)::int gross, count(*)::int n, max(s.sold_at) last_sale
    from public.vm_sale_lines l join public.vm_sales s on s.id = l.sale_id
    where l.market_id = p_market_id and s.status = 'completed' and l.settlement_id is null and l.vendor_id is not null
      and not coalesce((select v2.is_house from public.vm_vendors v2 where v2.id = l.vendor_id), false)
      and (app.can(p_market_id, 'vendor_mgmt', 'view') or app.can(p_market_id, 'checkout', 'manage') or app.is_vendor_self(l.vendor_id))
    group by l.vendor_id),
  rate as (
    select l.vendor_id, coalesce((select a.commission_pct from public.vm_agreements a where a.vendor_id = l.vendor_id and a.status = 'active' order by a.start_on desc limit 1),
      (select v.commission_pct from public.vm_vendors v where v.id = l.vendor_id),
      (select st.default_commission_pct from public.vm_settings st where st.market_id = p_market_id), 0) pct
    from lines l)
  select coalesce(jsonb_agg(jsonb_build_object('vendor_id', l.vendor_id, 'lines', l.n, 'gross_cents', l.gross, 'commission_pct', r.pct,
    'commission_cents', round(l.gross * r.pct / 100.0)::int, 'net_cents', l.gross - round(l.gross * r.pct / 100.0)::int, 'last_sale', l.last_sale)), '[]')
  from lines l join rate r on r.vendor_id = l.vendor_id
$$;
create or replace function public.vm_pending_sales(p_market_id uuid) returns jsonb language sql stable set search_path = '' as $$
  select app.vm_pending_sales(p_market_id) $$;

-- A vendor's own sold items, newest first.
create or replace function app.my_sales(p_market_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x.sold_at desc), '[]') from (
    select s.sold_at, s.sale_number, i.sku, l.description, l.qty, l.line_cents, l.settlement_id is not null settled
    from public.vm_sale_lines l join public.vm_sales s on s.id = l.sale_id left join public.vm_items i on i.id = l.item_id
    where l.market_id = p_market_id and s.status = 'completed' and l.vendor_id is not null and app.is_vendor_self(l.vendor_id)
    order by s.sold_at desc limit 300) x
$$;
create or replace function public.my_sales(p_market_id uuid) returns jsonb language sql stable set search_path = '' as $$
  select app.my_sales(p_market_id) $$;

revoke execute on function app.vm_pending_sales(uuid), app.my_sales(uuid), app.products_check_item(), app.items_unlist_sold() from public, anon;
grant execute on function app.vm_pending_sales(uuid), app.my_sales(uuid) to authenticated;
revoke execute on function public.vm_pending_sales(uuid), public.my_sales(uuid) from public, anon;
grant execute on function public.vm_pending_sales(uuid), public.my_sales(uuid) to authenticated;
