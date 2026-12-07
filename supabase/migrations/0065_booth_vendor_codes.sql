-- Vendor codes from booth numbers: booth 12 gives 12-1, and a second vendor sharing booth 12 gives 12-2. Tags read 12-1-0042.
-- Guardrails so a vendor who leaves never has their sales, tags or rent land on someone else:
--  * Every sale is credited to the vendor recorded on the tag's item (vendor_id), never by the code printed on the tag.
--  * A code is only reused once its former vendor has nothing left on the floor and no unsettled sales.
--  * A reused code keeps counting tag numbers past every tag ever printed with it, so no tag number repeats.
--  * Checkout refuses tags and no-tag sales for a vendor who has left; a manager settles those with the former vendor.

alter table public.vm_vendors drop constraint if exists vm_vendors_vendor_code_check;
alter table public.vm_vendors add constraint vm_vendors_vendor_code_check check (vendor_code ~ '^[A-Z0-9]{1,8}(-[0-9]{1,2})?$');
drop index if exists public.vm_vendor_code_per_market;
drop index if exists public.vm_vendors_market_code;
create unique index if not exists vm_vendors_code_current on public.vm_vendors (market_id, vendor_code) where status <> 'former';

-- Is this code free for a vendor at this Market? Held by a current vendor: no. Held by a former vendor with items on the floor or unsettled sales: no.
create or replace function app.vm_code_free(p_market_id uuid, p_code text, p_except uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (
    select 1 from public.vm_vendors v where v.market_id = p_market_id and v.vendor_code = p_code and v.id is distinct from p_except
      and (v.status <> 'former'
        or exists (select 1 from public.vm_items i where i.vendor_id = v.id and i.status in ('available', 'on_hold'))
        or exists (select 1 from public.vm_sale_lines l join public.vm_sales s on s.id = l.sale_id
                   where l.vendor_id = v.id and l.settlement_id is null and s.status = 'completed')))
$$;

-- Owner: set a vendor's code from a booth number (B-12 or 12), taking the first free suffix: 12-1, then 12-2 for a booth shared by two vendors.
create or replace function app.vm_assign_booth_code(p_vendor_id uuid, p_booth text) returns text
language plpgsql security definer set search_path = '' as $$
declare v public.vm_vendors; base text; code text; k int;
begin
  perform app.deny_anon();
  select * into v from public.vm_vendors where id = p_vendor_id for update;
  if not found or not app.can(v.market_id, 'vendor_mgmt', 'edit') then raise exception 'Vendor not found'; end if;
  if v.status = 'former' then raise exception 'This vendor has left. Codes go to current vendors only'; end if;
  base := upper(regexp_replace(coalesce(p_booth, ''), '[^A-Za-z0-9]', '', 'g'));
  if base = '' or char_length(base) > 8 then raise exception 'Use a booth number of up to 8 letters or digits'; end if;
  if v.vendor_code ~ ('^' || base || '-[0-9]+$') then return v.vendor_code; end if;
  for k in 1..20 loop
    code := base || '-' || k;
    if app.vm_code_free(v.market_id, code, v.id) then
      -- a former vendor who is fully settled gives the code up
      update public.vm_vendors set vendor_code = null where market_id = v.market_id and vendor_code = code and status = 'former' and id <> v.id;
      update public.vm_vendors set vendor_code = code where id = v.id;
      perform app.log('vendor_code', null, jsonb_build_object('vendor_id', v.id, 'from', v.vendor_code, 'to', code));
      return code;
    end if;
  end loop;
  raise exception 'Booth % already has 20 vendor codes in use', base;
end $$;
create or replace function public.vm_assign_booth_code(p_vendor_id uuid, p_booth text) returns text language sql set search_path = '' as $$ select app.vm_assign_booth_code(p_vendor_id, p_booth) $$;

-- Any code change (by hand, import or the function above) must be free.
create or replace function app.vm_code_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.vendor_code is not null and (tg_op = 'INSERT' or new.vendor_code is distinct from old.vendor_code)
     and not app.vm_code_free(new.market_id, new.vendor_code, new.id) then
    raise exception 'Code % still belongs to another vendor, or to a vendor who left with items on the floor or unsettled sales', new.vendor_code;
  end if;
  return new;
end $$;
create or replace trigger vm_vendors_code_guard before insert or update of vendor_code on public.vm_vendors for each row execute function app.vm_code_guard();

-- New tags count past every tag ever printed with the code, so a reused code never repeats a tag number.
create or replace function app.vm_item_sku() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v public.vm_vendors; n int; top int;
begin
  select * into v from public.vm_vendors where id = new.vendor_id for update;
  if v.market_id is distinct from new.market_id then raise exception 'That vendor belongs to a different Market'; end if;
  if tg_op = 'INSERT' then
    if v.status = 'former' then raise exception '% has left this Market. Add items for current vendors only', v.name; end if;
    if v.vendor_code is null then raise exception 'Give % a vendor code first', v.name; end if;
    if coalesce(trim(new.sku), '') = '' then
      select coalesce(max(substring(i.sku from length(v.vendor_code) + 2)::int), 0) into top
        from public.vm_items i where i.market_id = v.market_id and i.sku ~ ('^' || replace(v.vendor_code, '-', '\-') || '-[0-9]+$');
      n := greatest(v.next_item_no, top + 1);
      new.sku := v.vendor_code || '-' || lpad(n::text, 4, '0');
      update public.vm_vendors set next_item_no = n + 1 where id = v.id;
    else
      new.sku := upper(trim(new.sku));
      if new.sku ~ ('^' || replace(v.vendor_code, '-', '\-') || '-[0-9]+$') then
        n := substring(new.sku from length(v.vendor_code) + 2)::int;
        update public.vm_vendors set next_item_no = greatest(next_item_no, n + 1) where id = v.id;
      end if;
    end if;
  else
    new.sku := old.sku; new.updated_at := now();
  end if;
  return new;
end $$;

-- Checkout: never ring a sale for a vendor who has left.
create or replace function app.vm_sale_line_guard() returns trigger language plpgsql security definer set search_path = '' as $$
declare v public.vm_vendors;
begin
  if new.vendor_id is null then return new; end if;
  select * into v from public.vm_vendors where id = new.vendor_id;
  if v.status = 'former' then
    raise exception '% (code %) has left this Market, so this sale cannot be credited to them at the counter. Set the item aside for a manager', v.name, coalesce(v.vendor_code, 'none');
  end if;
  return new;
end $$;
create or replace trigger vm_sale_lines_vendor_guard before insert on public.vm_sale_lines for each row execute function app.vm_sale_line_guard();

-- The no-tag vendor list at checkout shows booth codes first and current vendors only.
create or replace function app.pos_vendor_list(p_market_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', coalesce(business_name, name), 'vendor_code', vendor_code) order by vendor_code), '[]')
  from public.vm_vendors where market_id = p_market_id and status in ('active','applicant') and vendor_code is not null
    and app.has_feature('checkout', p_market_id) and app.can_redeem_for(p_market_id)
$$;

revoke execute on function app.vm_code_free(uuid, text, uuid), app.vm_code_guard(), app.vm_sale_line_guard() from public, anon, authenticated;
revoke execute on function app.vm_assign_booth_code(uuid, text), public.vm_assign_booth_code(uuid, text) from public, anon;
grant execute on function app.vm_assign_booth_code(uuid, text), public.vm_assign_booth_code(uuid, text) to authenticated;
