-- The roles the signed-in person holds anywhere (for showing the right guides under Learn → Resources).
-- Unlike app.my_training_roles(), this does not depend on the Training module being on.
create or replace function app.my_roles() returns text[]
language sql stable security definer set search_path = '' as $$
  select case when app.acting_staff() is not null then array['market_staff'] else array_remove(array[
    case when app.is_admin() then 'admin' end,
    case when exists (select 1 from public.markets m where m.owner_id = auth.uid()) then 'market_owner' end,
    case when app.acting_staff() is not null or exists (select 1 from public.market_staff s where s.email is not null and s.email = lower(auth.jwt() ->> 'email')
      and coalesce((auth.jwt() ->> 'email_verified')::boolean, (select u.email_confirmed_at is not null from auth.users u where u.id = auth.uid()), false)) then 'market_staff' end,
    case when exists (select 1 from public.storefronts f where f.owner_id = auth.uid()) then 'storefront_owner' end], null) end
$$;
revoke execute on function app.my_roles() from public, anon;
grant execute on function app.my_roles() to authenticated;
create function public.my_roles() returns text[] language sql security invoker set search_path = '' as $$ select app.my_roles() $$;
revoke execute on function public.my_roles() from public, anon;
grant execute on function public.my_roles() to authenticated;
