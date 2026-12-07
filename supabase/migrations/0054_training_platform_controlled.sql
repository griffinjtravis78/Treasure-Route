-- Training is controlled by Treasure Route only: provisioning decides which Markets have it, and Market owners cannot switch it off.
create or replace function app.platform_module(p_key text) returns boolean language sql immutable set search_path = '' as $$
  select p_key in ('training')
$$;

create or replace function app.module_on(p_key text, p_market_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when not exists (select 1 from public.features where key = p_key) then true
    when app.platform_module(p_key) then app.module_available(p_key, p_market_id)
    else app.module_available(p_key, p_market_id)
         and coalesce((select enabled from public.market_modules where market_id = p_market_id and feature_key = p_key), true) end
$$;

do $$ declare d text; begin
  d := pg_get_functiondef('app.owner_set_module'::regproc);
  if position($a$  if p_enabled and not app.module_available$a$ in d) = 0 then raise exception 'Text not found in owner_set_module'; end if;
  d := replace(d, $a$  if p_enabled and not app.module_available$a$,
    $a$  if app.platform_module(p_key) then raise exception 'Treasure Route manages this module for your Market'; end if;
  if p_enabled and not app.module_available$a$);
  execute d;
end $$;

revoke execute on function app.platform_module(text) from public, anon;
grant execute on function app.platform_module(text) to authenticated;
