-- 1. Vendors can read their Market's markdown schedule (vm_vendors is not readable by vendors, so check through a helper).
create or replace function app.is_vendor_at(p_market_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.vm_vendors v join public.storefronts s on s.id = v.storefront_id where v.market_id = p_market_id and s.owner_id = auth.uid())
$$;
revoke execute on function app.is_vendor_at(uuid) from public, anon;
grant execute on function app.is_vendor_at(uuid) to authenticated;
drop policy "vendors read schedules" on public.vm_markdown_rules;
create policy "vendors read schedules" on public.vm_markdown_rules for select to authenticated
  using (app.module_on('audits', market_id) and (app.is_vendor_self(vendor_id) or (vendor_id is null and app.is_vendor_at(market_id))));

-- 2. A hold locks in the markdown the item has when it is held (worked out before the item leaves the floor).
do $$
declare def text; r record;
begin
  select pg_get_functiondef('app.hold_create'::regproc) into def;
  for r in select * from (values
    ($a$v_min int;$a$, $b$v_min int; v_unit int;$b$),
    ($a$    update public.vm_items set quantity = quantity - v_qty, status = case when quantity - v_qty = 0 then 'on_hold' else status end where id = it.id;$a$,
     $b$    v_unit := it.price_cents - round(it.price_cents * app.item_markdown_pct(it.id) / 100.0)::int;
    update public.vm_items set quantity = quantity - v_qty, status = case when quantity - v_qty = 0 then 'on_hold' else status end where id = it.id;$b$),
    ($a$v_qty, it.price_cents - round(it.price_cents * app.item_markdown_pct(it.id) / 100.0)::int, it.taxable);$a$, $b$v_qty, v_unit, it.taxable);$b$),
    ($a$v_sub := v_sub + (it.price_cents - round(it.price_cents * app.item_markdown_pct(it.id) / 100.0)::int) * v_qty;$a$, $b$v_sub := v_sub + v_unit * v_qty;$b$),
    ($a$v_taxable := v_taxable + (it.price_cents - round(it.price_cents * app.item_markdown_pct(it.id) / 100.0)::int) * v_qty;$a$, $b$v_taxable := v_taxable + v_unit * v_qty;$b$)
  ) as t(old, new) loop
    if position(r.old in def) = 0 then raise exception 'Text not found in app.hold_create: %', left(r.old, 50); end if;
    def := replace(def, r.old, r.new);
  end loop;
  execute def;
end $$;
