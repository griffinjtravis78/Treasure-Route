-- The signed-in person's team record at a Market (for their own time clock card).
create function public.my_staff_id_for(p_market_id uuid) returns uuid language sql security invoker set search_path = '' as $$ select app.my_staff_id(p_market_id) $$;
revoke execute on function public.my_staff_id_for(uuid) from public, anon;
grant execute on function public.my_staff_id_for(uuid) to authenticated;
