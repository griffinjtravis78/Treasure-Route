-- Training is a module like the others: Treasure Route provisions it (admins / pilot Markets / everyone), and a Market owner can
-- switch it off for their Market. A person sees a course when the course's audience includes their role AND Training is on
-- for the Market they are at. Admins always see everything.

insert into public.features (key, name, description, status)
values ('training', 'Training', 'Courses from Treasure Route for Market owners, team members and Storefront owners, with completion tracking.', 'pilot')
on conflict (key) do nothing;
insert into public.feature_grants (feature_key, market_id, note)
select 'training', 'b0000000-0000-4000-8000-000000000001', 'Pilot: demo Market (Route 66 Relics)'
where exists (select 1 from public.markets where id = 'b0000000-0000-4000-8000-000000000001')
  and not exists (select 1 from public.feature_grants where feature_key = 'training' and market_id = 'b0000000-0000-4000-8000-000000000001');

create or replace function app.my_training_roles() returns text[]
language sql stable security definer set search_path = '' as $$
  select case when app.acting_staff() is not null then
      case when exists (select 1 from public.market_staff s where s.id = app.acting_staff() and app.module_on('training', s.market_id)) then array['market_staff'] else '{}'::text[] end
    else array_remove(array[
    case when exists (select 1 from public.markets m where m.owner_id = auth.uid() and app.module_on('training', m.id)) then 'market_owner' end,
    case when exists (select 1 from public.market_staff s where s.email is not null and s.email = lower(auth.jwt() ->> 'email') and app.module_on('training', s.market_id)
      and coalesce((auth.jwt() ->> 'email_verified')::boolean, (select u.email_confirmed_at is not null from auth.users u where u.id = auth.uid()), false)) then 'market_staff' end,
    case when exists (select 1 from public.storefronts f where f.owner_id = auth.uid() and f.market_id is not null and app.module_on('training', f.market_id)) then 'storefront_owner' end], null) end
$$;

-- The owner's module list in my_market_access includes Training.
do $$ declare d text; begin
  d := pg_get_functiondef('app.my_market_access'::regproc);
  if position($a$'pricing','facilities']$a$ in d) = 0 then raise exception 'Text not found in my_market_access'; end if;
  d := replace(d, $a$'pricing','facilities']$a$, $a$'pricing','facilities','training']$a$);
  execute d;
end $$;
