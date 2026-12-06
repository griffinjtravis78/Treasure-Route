-- Whether a module is switched on for a Market (screens use it to show optional parts, e.g. gift cards at checkout).
create function public.market_module_on(p_market_id uuid, p_key text) returns boolean language sql security invoker set search_path = '' as $$ select app.module_on(p_key, p_market_id) $$;
revoke execute on function public.market_module_on(uuid, text) from public, anon;
grant execute on function public.market_module_on(uuid, text) to authenticated;
