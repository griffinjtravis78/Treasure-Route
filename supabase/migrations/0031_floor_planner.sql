-- Floor planner: each Market draws its floors to scale (feet). Spaces from vendor management get a position and size;
-- fixtures (walls, aisles, counter, entrances, restrooms, stairs) are drawn alongside. A Market can publish a floor so
-- shoppers see a "Find a booth" map with each Storefront's spot. Provisioning switch: 'floor_plan'.

insert into public.features (key, name, description, status) values
  ('floor_plan', 'Floor planner', 'Draw each floor to scale with spaces and fixtures, see what is rented, and optionally show shoppers a booth map.', 'admins');

create table public.vm_floors (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets(id) on delete cascade,
  name text not null default 'Main floor' check (char_length(name) between 1 and 40),
  width_ft integer not null default 100 check (width_ft between 10 and 1000),
  depth_ft integer not null default 60 check (depth_ft between 10 and 1000),
  sort integer not null default 0,
  public boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.vm_floors (market_id, sort);

alter table public.vm_spaces add column if not exists floor_id uuid references public.vm_floors(id) on delete set null;
alter table public.vm_spaces add column if not exists x numeric(7,1);
alter table public.vm_spaces add column if not exists y numeric(7,1);
alter table public.vm_spaces add column if not exists w numeric(7,1) check (w is null or w > 0);
alter table public.vm_spaces add column if not exists h numeric(7,1) check (h is null or h > 0);

create table public.vm_floor_features (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets(id) on delete cascade,
  floor_id uuid not null references public.vm_floors(id) on delete cascade,
  kind text not null check (kind in ('wall','aisle','counter','entrance','restroom','stairs','office','other')),
  label text check (char_length(label) <= 40),
  x numeric(7,1) not null, y numeric(7,1) not null,
  w numeric(7,1) not null check (w > 0), h numeric(7,1) not null check (h > 0)
);
create index on public.vm_floor_features (floor_id);

-- The floor planner works whenever any vendor module, or the floor planner itself, is on.
create or replace function app.vm_enabled(p_market_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.has_feature('vendor_mgmt', p_market_id) or app.has_feature('inventory', p_market_id)
      or app.has_feature('checkout', p_market_id) or app.has_feature('floor_plan', p_market_id)
$$;
drop policy "tenant managers with vendor management" on public.vm_spaces;
create policy "tenant managers with vendor modules" on public.vm_spaces for all to authenticated
  using (app.vm_enabled(market_id) and app.can_manage_market(market_id))
  with check (app.vm_enabled(market_id) and app.can_manage_market(market_id));

alter table public.vm_floors enable row level security;
alter table public.vm_floor_features enable row level security;
create policy "managers: floors" on public.vm_floors for all to authenticated
  using (app.has_feature('floor_plan', market_id) and app.can_manage_market(market_id))
  with check (app.has_feature('floor_plan', market_id) and app.can_manage_market(market_id));
create policy "managers: floor features" on public.vm_floor_features for all to authenticated
  using (app.has_feature('floor_plan', market_id) and app.can_manage_market(market_id))
  with check (app.has_feature('floor_plan', market_id) and app.can_manage_market(market_id));
revoke all on public.vm_floors, public.vm_floor_features from anon;
grant select, insert, update, delete on public.vm_floors, public.vm_floor_features to authenticated;

-- A fixture's floor must belong to the same Market, and so must a space's floor.
create or replace function app.vm_floor_same_market() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.floor_id is not null and (select market_id from public.vm_floors where id = new.floor_id) is distinct from new.market_id then
    raise exception 'That floor belongs to a different Market'; end if;
  return new;
end $$;
create trigger vm_floor_features_same_market before insert or update on public.vm_floor_features for each row execute function app.vm_floor_same_market();
create trigger vm_spaces_floor_same_market before insert or update of floor_id on public.vm_spaces for each row execute function app.vm_floor_same_market();
revoke execute on function app.vm_floor_same_market() from public, anon, authenticated;

-- Who is in each space right now, for the owner's planner (needs no access to agreements themselves).
create or replace function app.floor_occupancy(p_market_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('space_id', a.space_id, 'vendor', v.name, 'vendor_code', v.vendor_code, 'rent_cents', a.rent_cents, 'end_on', a.end_on)), '[]')
  from public.vm_agreements a join public.vm_vendors v on v.id = a.vendor_id
  where a.market_id = p_market_id and a.status = 'active' and a.space_id is not null
    and app.has_feature('floor_plan', p_market_id) and app.can_manage_market(p_market_id)
$$;

-- Is a module on for a Market itself (regardless of who is looking)? Used for shopper-facing views.
create or replace function app.market_has_feature(p_key text, p_market_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select f.status = 'on' or (f.status = 'pilot' and exists (select 1 from public.feature_grants g where g.feature_key = f.key and g.market_id = p_market_id))
                   from public.features f where f.key = p_key), false)
$$;
revoke execute on function app.market_has_feature(text, uuid) from public;
grant execute on function app.market_has_feature(text, uuid) to anon, authenticated;

-- Shopper booth map: published floors of Markets with the floor planner on. Shows each space's label and, if rented by a vendor with a live Storefront, that Storefront.
create or replace function app.public_floor_plan(p_market_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not app.market_has_feature('floor_plan', p_market_id)
              or not exists (select 1 from public.vm_floors f where f.market_id = p_market_id and f.public)
              or not exists (select 1 from public.markets m where m.id = p_market_id and m.status = 'approved') then null
  else jsonb_build_object(
    'floors', (select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'width_ft', f.width_ft, 'depth_ft', f.depth_ft) order by f.sort, f.name)
               from public.vm_floors f where f.market_id = p_market_id and f.public),
    'features', (select coalesce(jsonb_agg(jsonb_build_object('floor_id', x.floor_id, 'kind', x.kind, 'label', x.label, 'x', x.x, 'y', x.y, 'w', x.w, 'h', x.h)), '[]')
                 from public.vm_floor_features x join public.vm_floors f on f.id = x.floor_id where f.market_id = p_market_id and f.public),
    'spaces', (select coalesce(jsonb_agg(jsonb_build_object('floor_id', s.floor_id, 'label', s.label, 'x', s.x, 'y', s.y, 'w', s.w, 'h', s.h,
                 'storefront_id', sf.id, 'storefront', sf.name)), '[]')
               from public.vm_spaces s join public.vm_floors f on f.id = s.floor_id
               left join public.vm_agreements a on a.space_id = s.id and a.status = 'active'
               left join public.vm_vendors v on v.id = a.vendor_id
               left join public.storefronts sf on sf.id = v.storefront_id and sf.status = 'active'
               where f.market_id = p_market_id and f.public and s.status <> 'inactive' and s.x is not null))
  end
$$;

revoke execute on function app.floor_occupancy(uuid), app.public_floor_plan(uuid) from public;
grant execute on function app.floor_occupancy(uuid) to authenticated;
grant execute on function app.public_floor_plan(uuid) to anon, authenticated;
revoke execute on function app.floor_occupancy(uuid) from anon;

create function public.floor_occupancy(p_market_id uuid) returns jsonb language sql security invoker set search_path = '' as $$ select app.floor_occupancy(p_market_id) $$;
create function public.public_floor_plan(p_market_id uuid) returns jsonb language sql security invoker set search_path = '' as $$ select app.public_floor_plan(p_market_id) $$;
revoke execute on function public.floor_occupancy(uuid), public.public_floor_plan(uuid) from public, anon, authenticated;
grant execute on function public.floor_occupancy(uuid) to authenticated;
grant execute on function public.public_floor_plan(uuid) to anon, authenticated;
