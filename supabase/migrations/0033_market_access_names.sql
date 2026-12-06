-- my_market_access also returns each Market's name, city and status, so staff screens need no direct read of the markets table.
create or replace function app.my_market_access() returns jsonb
language sql stable security definer set search_path = '' as $$
  with mine as (
    select m.id, 'owner'::text as role, null::jsonb as perms, null::text as title from public.markets m where m.owner_id = auth.uid()
    union all
    select s.market_id, 'staff', s.permissions, s.title from public.market_staff s join public.markets m on m.id = s.market_id
    where s.email = lower(auth.jwt() ->> 'email') and m.owner_id is distinct from auth.uid()
      and coalesce((auth.jwt() ->> 'email_verified')::boolean, (select u.email_confirmed_at is not null from auth.users u where u.id = auth.uid()), false)),
  mods as (select unnest(array['redeem','games','vendor_mgmt','inventory','checkout','floor_plan']) as key)
  select coalesce(jsonb_agg(jsonb_build_object('market_id', x.id, 'name', mk.name, 'city', mk.city, 'status', mk.status, 'role', x.role, 'title', x.title,
    'modules', (select coalesce(jsonb_object_agg(mods.key, case when x.role = 'owner' then 'manage' else coalesce(x.perms ->> mods.key, 'none') end), '{}')
                from mods where app.module_on(mods.key, x.id) and (x.role = 'owner' or app.level_rank(x.perms ->> mods.key) > 0))) order by x.role, mk.name), '[]')
  from mine x join public.markets mk on mk.id = x.id
$$;
