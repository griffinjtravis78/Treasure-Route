-- The vendor's own record also says which markdown schedule they chose and whether their Market uses audits and markdowns.
create or replace function app.my_vendor_records() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'market_id', v.market_id, 'name', v.name, 'vendor_code', v.vendor_code,
    'markdown_mode', v.markdown_mode, 'audits_on', app.module_on('audits', v.market_id))), '[]')
  from public.vm_vendors v join public.storefronts s on s.id = v.storefront_id where s.owner_id = auth.uid()
$$;
