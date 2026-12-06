-- Market configuration portal: three layers of access, all enforced here.
--   1. Treasure Route provisions a module to a Market (features + feature_grants, from Admin > Provisioning).
--   2. The Market owner turns provisioned modules on or off for their Market (market_modules).
--   3. The owner adds team members and sets each one's level per module: none, view, edit or manage (market_staff.permissions).
-- Owners and Treasure Route admins have full access to every module that is on. Core modules that need no provisioning:
-- 'redeem' (coupon and prize redemption) and 'games' (Booth Bingo).

-- ---------- module switches per Market ----------
create table public.market_modules (
  market_id uuid not null references public.markets(id) on delete cascade,
  feature_key text not null references public.features(key) on delete cascade,
  enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (market_id, feature_key)
);
alter table public.market_modules enable row level security;
create policy "owners and admins read module switches" on public.market_modules for select to authenticated
  using (app.is_admin() or app.owns_market(market_id));
revoke all on public.market_modules from anon;
grant select on public.market_modules to authenticated;

-- Has Treasure Route made this module available to this Market (or to an admin during the admins-only stage)?
create or replace function app.module_available(p_key text, p_market_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select case f.status
      when 'on' then true
      when 'off' then false
      when 'admins' then app.is_admin()
      when 'pilot' then app.is_admin() or exists (select 1 from public.feature_grants g where g.feature_key = f.key and g.market_id = p_market_id)
    end from public.features f where f.key = p_key), false)
$$;

-- Available AND not switched off by the Market. Core modules (no feature row) are always on.
create or replace function app.module_on(p_key text, p_market_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when not exists (select 1 from public.features where key = p_key) then true
    else app.module_available(p_key, p_market_id)
         and coalesce((select enabled from public.market_modules where market_id = p_market_id and feature_key = p_key), true) end
$$;

-- ---------- team permissions ----------
alter table public.market_staff add column if not exists permissions jsonb not null default '{"redeem":"edit","checkout":"edit"}'::jsonb;
alter table public.market_staff add column if not exists title text check (char_length(title) <= 40);

create or replace function app.level_rank(p_level text) returns integer
language sql immutable set search_path = '' as $$
  select case p_level when 'view' then 1 when 'edit' then 2 when 'manage' then 3 else 0 end
$$;

-- Can the signed-in person do this in this Market's module at this level?
create or replace function app.can(p_market_id uuid, p_module text, p_level text) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.module_on(p_module, p_market_id) and (
    app.is_admin() or app.owns_market(p_market_id) or exists (
      select 1 from public.market_staff s
      where s.market_id = p_market_id and s.email = lower(auth.jwt() ->> 'email')
        and coalesce((auth.jwt() ->> 'email_verified')::boolean, (select u.email_confirmed_at is not null from auth.users u where u.id = auth.uid()), false)
        and app.level_rank(s.permissions ->> p_module) >= app.level_rank(p_level)))
$$;

-- Existing helpers now follow the role model.
create or replace function app.can_redeem_for(p_market_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select app.can(p_market_id, 'redeem', 'edit') $$;
create or replace function app.vm_enabled(p_market_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.module_on('vendor_mgmt', p_market_id) or app.module_on('inventory', p_market_id)
      or app.module_on('checkout', p_market_id) or app.module_on('floor_plan', p_market_id)
$$;

-- Everything the signed-in person can reach, Market by Market: role, and their level in each module that is on.
create or replace function app.my_market_access() returns jsonb
language sql stable security definer set search_path = '' as $$
  with mine as (
    select m.id, 'owner'::text as role, null::jsonb as perms, null::text as title from public.markets m where m.owner_id = auth.uid()
    union all
    select s.market_id, 'staff', s.permissions, s.title from public.market_staff s join public.markets m on m.id = s.market_id
    where s.email = lower(auth.jwt() ->> 'email') and m.owner_id is distinct from auth.uid()
      and coalesce((auth.jwt() ->> 'email_verified')::boolean, (select u.email_confirmed_at is not null from auth.users u where u.id = auth.uid()), false)),
  mods as (select unnest(array['redeem','games','vendor_mgmt','inventory','checkout','floor_plan']) as key)
  select coalesce(jsonb_agg(jsonb_build_object('market_id', x.id, 'role', x.role, 'title', x.title,
    'modules', (select coalesce(jsonb_object_agg(mods.key, case when x.role = 'owner' then 'manage' else coalesce(x.perms ->> mods.key, 'none') end), '{}')
                from mods where app.module_on(mods.key, x.id) and (x.role = 'owner' or app.level_rank(x.perms ->> mods.key) > 0)))), '[]')
  from mine x
$$;

-- The owner's module list for the config portal: every module, whether Treasure Route has made it available, and whether it is on.
create or replace function app.market_module_settings(p_market_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('key', f.key, 'name', f.name, 'description', f.description,
    'available', app.module_available(f.key, p_market_id),
    'enabled', coalesce((select enabled from public.market_modules mm where mm.market_id = p_market_id and mm.feature_key = f.key), true)) order by f.name), '[]')
  from public.features f where app.is_admin() or app.owns_market(p_market_id)
$$;

create or replace function app.owner_set_module(p_market_id uuid, p_key text, p_enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (app.is_admin() or app.owns_market(p_market_id)) then raise exception 'Only the Market owner can change modules'; end if;
  if p_enabled and not app.module_available(p_key, p_market_id) then raise exception 'Treasure Route has not made this module available to your Market yet'; end if;
  insert into public.market_modules (market_id, feature_key, enabled) values (p_market_id, p_key, p_enabled)
    on conflict (market_id, feature_key) do update set enabled = excluded.enabled, updated_at = now();
  perform app.log('market_module', null, jsonb_build_object('market_id', p_market_id, 'feature', p_key, 'enabled', p_enabled));
end $$;

-- Add or update a team member with a level per module (owners only).
create or replace function app.owner_save_member(p_market_id uuid, p_email text, p_name text, p_title text, p_permissions jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_email text := lower(trim(p_email)); k text; v_clean jsonb := '{}';
begin
  if not app.owns_market(p_market_id) and not app.is_admin() then raise exception 'Only the Market owner can manage the team'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email address'; end if;
  for k in select jsonb_object_keys(coalesce(p_permissions, '{}')) loop
    if k not in ('redeem','games','vendor_mgmt','inventory','checkout','floor_plan') then raise exception 'Unknown module %', k; end if;
    if coalesce(p_permissions ->> k, 'none') not in ('none','view','edit','manage') then raise exception 'Unknown level for %', k; end if;
    if p_permissions ->> k <> 'none' then v_clean := v_clean || jsonb_build_object(k, p_permissions ->> k); end if;
  end loop;
  if not exists (select 1 from public.market_staff where market_id = p_market_id and email = v_email)
     and (select count(*) from public.market_staff where market_id = p_market_id) >= 25 then raise exception 'A Market can have up to 25 team members'; end if;
  insert into public.market_staff (market_id, email, name, title, permissions, added_by)
    values (p_market_id, v_email, nullif(trim(p_name), ''), nullif(trim(p_title), ''), v_clean, auth.uid())
    on conflict (market_id, email) do update set name = coalesce(excluded.name, public.market_staff.name), title = excluded.title, permissions = excluded.permissions
    returning id into v_id;
  perform app.log('team_member_saved', null, jsonb_build_object('market_id', p_market_id, 'email', v_email, 'permissions', v_clean));
  return v_id;
end $$;

-- ---------- replace module access rules with role checks ----------
drop policy "tenant managers with vendor modules" on public.vm_vendors;
create policy "team: read vendors" on public.vm_vendors for select to authenticated
  using (app.can(market_id, 'vendor_mgmt', 'view') or app.can(market_id, 'inventory', 'view'));
create policy "team: add vendors" on public.vm_vendors for insert to authenticated
  with check (app.can(market_id, 'vendor_mgmt', 'edit') or app.can(market_id, 'inventory', 'manage'));
create policy "team: edit vendors" on public.vm_vendors for update to authenticated
  using (app.can(market_id, 'vendor_mgmt', 'edit') or app.can(market_id, 'inventory', 'manage'))
  with check (app.can(market_id, 'vendor_mgmt', 'edit') or app.can(market_id, 'inventory', 'manage'));
create policy "team: delete vendors" on public.vm_vendors for delete to authenticated using (app.can(market_id, 'vendor_mgmt', 'manage'));

drop policy "tenant managers with vendor modules" on public.vm_spaces;
create policy "team: read spaces" on public.vm_spaces for select to authenticated
  using (app.can(market_id, 'vendor_mgmt', 'view') or app.can(market_id, 'floor_plan', 'view'));
create policy "team: change spaces" on public.vm_spaces for all to authenticated
  using (app.can(market_id, 'vendor_mgmt', 'edit') or app.can(market_id, 'floor_plan', 'edit'))
  with check (app.can(market_id, 'vendor_mgmt', 'edit') or app.can(market_id, 'floor_plan', 'edit'));

do $$ declare t text;
begin
  foreach t in array array['vm_agreements','vm_documents'] loop
    execute format('drop policy "tenant managers with vendor management" on public.%I', t);
    execute format($p$create policy "team: read" on public.%I for select to authenticated using (app.can(market_id, 'vendor_mgmt', 'view'))$p$, t);
    execute format($p$create policy "team: change" on public.%I for all to authenticated using (app.can(market_id, 'vendor_mgmt', 'edit')) with check (app.can(market_id, 'vendor_mgmt', 'edit'))$p$, t);
  end loop;
end $$;

drop policy "tenant managers with vendor modules" on public.vm_ledger;
create policy "team: read ledger" on public.vm_ledger for select to authenticated
  using (app.can(market_id, 'vendor_mgmt', 'view') or app.can(market_id, 'checkout', 'manage'));
create policy "team: change ledger" on public.vm_ledger for all to authenticated
  using (app.can(market_id, 'vendor_mgmt', 'edit')) with check (app.can(market_id, 'vendor_mgmt', 'edit'));

drop policy "managers: items" on public.vm_items;
drop policy "clerks read items" on public.vm_items;
create policy "team: read items" on public.vm_items for select to authenticated
  using (app.can(market_id, 'inventory', 'view') or app.can(market_id, 'checkout', 'edit'));
create policy "team: change items" on public.vm_items for all to authenticated
  using (app.can(market_id, 'inventory', 'edit')) with check (app.can(market_id, 'inventory', 'edit'));

drop policy "managers: sales" on public.vm_sales;
drop policy "clerks: own sales" on public.vm_sales;
create policy "team: read sales" on public.vm_sales for select to authenticated
  using (app.can(market_id, 'checkout', 'manage') or (clerk_id = auth.uid() and app.can(market_id, 'checkout', 'edit')));
drop policy "managers: sale lines" on public.vm_sale_lines;
drop policy "clerks: own sale lines" on public.vm_sale_lines;
create policy "team: read sale lines" on public.vm_sale_lines for select to authenticated
  using (app.can(market_id, 'checkout', 'manage')
         or (app.can(market_id, 'checkout', 'edit') and exists (select 1 from public.vm_sales s where s.id = sale_id and s.clerk_id = auth.uid())));

drop policy "managers: settings" on public.vm_settings;
drop policy "clerks read settings" on public.vm_settings;
create policy "team: read settings" on public.vm_settings for select to authenticated
  using (app.can(market_id, 'checkout', 'view') or app.can(market_id, 'inventory', 'view'));
create policy "team: change settings" on public.vm_settings for all to authenticated
  using (app.can(market_id, 'checkout', 'manage')) with check (app.can(market_id, 'checkout', 'manage'));
drop policy "managers: settlements" on public.vm_settlements;
create policy "team: read settlements" on public.vm_settlements for select to authenticated using (app.can(market_id, 'checkout', 'manage'));

drop policy "managers: floors" on public.vm_floors;
create policy "team: read floors" on public.vm_floors for select to authenticated using (app.can(market_id, 'floor_plan', 'view'));
create policy "team: change floors" on public.vm_floors for all to authenticated using (app.can(market_id, 'floor_plan', 'edit')) with check (app.can(market_id, 'floor_plan', 'edit'));
drop policy "managers: floor features" on public.vm_floor_features;
create policy "team: read fixtures" on public.vm_floor_features for select to authenticated using (app.can(market_id, 'floor_plan', 'view'));
create policy "team: change fixtures" on public.vm_floor_features for all to authenticated using (app.can(market_id, 'floor_plan', 'edit')) with check (app.can(market_id, 'floor_plan', 'edit'));

-- Vendor (sub-tenant) rules follow the Market's module switches too.
do $$ declare t text;
begin
  foreach t in array array['vm_agreements','vm_documents'] loop
    execute format('drop policy "vendors read their own records" on public.%I', t);
    execute format($p$create policy "vendors read their own records" on public.%I for select to authenticated
      using (app.module_on('vendor_mgmt', market_id) and app.is_vendor_self(vendor_id))$p$, t);
  end loop;
end $$;
drop policy "vendors read their own records" on public.vm_ledger;
create policy "vendors read their own records" on public.vm_ledger for select to authenticated using (app.vm_enabled(market_id) and app.is_vendor_self(vendor_id));
drop policy "vendors read own items" on public.vm_items;
drop policy "vendors add own items" on public.vm_items;
drop policy "vendors edit own unsold items" on public.vm_items;
create policy "vendors read own items" on public.vm_items for select to authenticated using (app.module_on('inventory', market_id) and app.is_vendor_self(vendor_id));
create policy "vendors add own items" on public.vm_items for insert to authenticated
  with check (app.module_on('inventory', market_id) and app.is_vendor_self(vendor_id) and status = 'available');
create policy "vendors edit own unsold items" on public.vm_items for update to authenticated
  using (app.module_on('inventory', market_id) and app.is_vendor_self(vendor_id) and status = 'available')
  with check (app.module_on('inventory', market_id) and app.is_vendor_self(vendor_id) and status in ('available','removed'));
drop policy "vendors: own sale lines" on public.vm_sale_lines;
create policy "vendors: own sale lines" on public.vm_sale_lines for select to authenticated
  using (app.module_on('checkout', market_id) and app.is_vendor_self(vendor_id) and app.sale_completed(sale_id));

-- ---------- functions follow the role model ----------
create or replace function app.pos_vendor_list(p_market_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'vendor_code', vendor_code) order by vendor_code), '[]')
  from public.vm_vendors where market_id = p_market_id and status in ('active','applicant') and app.can(p_market_id, 'checkout', 'edit')
$$;
create or replace function app.floor_occupancy(p_market_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('space_id', a.space_id, 'vendor', v.name, 'vendor_code', v.vendor_code, 'rent_cents', a.rent_cents, 'end_on', a.end_on)), '[]')
  from public.vm_agreements a join public.vm_vendors v on v.id = a.vendor_id
  where a.market_id = p_market_id and a.status = 'active' and a.space_id is not null and app.can(p_market_id, 'floor_plan', 'view')
$$;
create or replace function app.public_floor_plan_allowed(p_market_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.market_has_feature('floor_plan', p_market_id)
     and coalesce((select enabled from public.market_modules where market_id = p_market_id and feature_key = 'floor_plan'), true)
$$;

-- Rewrite the permission checks inside existing functions (fails loudly if a check is not where expected).
do $$
declare r record; def text; nd text;
begin
  for r in select * from (values
    ('pos_complete_sale', $a$app.has_feature('checkout', p_market_id) and app.can_redeem_for(p_market_id)$a$, $b$app.can(p_market_id, 'checkout', 'edit')$b$),
    ('pos_void_sale', $a$app.has_feature('checkout', s.market_id) and app.can_manage_market(s.market_id)$a$, $b$app.can(s.market_id, 'checkout', 'manage')$b$),
    ('vm_settlement_preview', $a$app.has_feature('checkout', p_market_id) and app.can_manage_market(p_market_id)$a$, $b$app.can(p_market_id, 'checkout', 'manage')$b$),
    ('vm_settle', $a$app.has_feature('checkout', p_market_id) and app.can_manage_market(p_market_id)$a$, $b$app.can(p_market_id, 'checkout', 'manage')$b$),
    ('vm_post_rent', $a$app.has_feature('vendor_mgmt', p_market_id) and app.can_manage_market(p_market_id)$a$, $b$app.can(p_market_id, 'vendor_mgmt', 'edit')$b$),
    ('owner_schedule_bingo', $a$v_market.owner_id is distinct from auth.uid() then raise exception 'Only the Market owner can schedule games here'$a$,
                             $b$not app.can(p_market_id, 'games', 'edit') then raise exception 'You do not have permission to schedule games here'$b$),
    ('owner_bingo_action', $a$not app.owns_market(v_game.market_id)$a$, $b$not app.can(v_game.market_id, 'games', 'edit')$b$),
    ('public_floor_plan', $a$not app.market_has_feature('floor_plan', p_market_id)$a$, $b$not app.public_floor_plan_allowed(p_market_id)$b$)
  ) as t(fn, old, new) loop
    select pg_get_functiondef(p.oid) into def from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname = r.fn;
    if def is null or position(r.old in def) = 0 then raise exception 'Permission check not found in app.%', r.fn; end if;
    nd := replace(def, r.old, r.new);
    execute nd;
  end loop;
end $$;

-- ---------- grants ----------
revoke execute on function app.module_available(text, uuid), app.module_on(text, uuid), app.can(uuid, text, text), app.my_market_access(),
  app.market_module_settings(uuid), app.owner_set_module(uuid, text, boolean), app.owner_save_member(uuid, text, text, text, jsonb), app.public_floor_plan_allowed(uuid) from public;
grant execute on function app.module_available(text, uuid), app.module_on(text, uuid), app.can(uuid, text, text), app.public_floor_plan_allowed(uuid) to anon, authenticated;
grant execute on function app.my_market_access(), app.market_module_settings(uuid), app.owner_set_module(uuid, text, boolean), app.owner_save_member(uuid, text, text, text, jsonb) to authenticated;
grant execute on function app.level_rank(text) to anon, authenticated;

create function public.my_market_access() returns jsonb language sql security invoker set search_path = '' as $$ select app.my_market_access() $$;
create function public.market_module_settings(p_market_id uuid) returns jsonb language sql security invoker set search_path = '' as $$ select app.market_module_settings(p_market_id) $$;
create function public.owner_set_module(p_market_id uuid, p_key text, p_enabled boolean) returns void language sql security invoker set search_path = '' as $$ select app.owner_set_module(p_market_id, p_key, p_enabled) $$;
create function public.owner_save_member(p_market_id uuid, p_email text, p_name text default null, p_title text default null, p_permissions jsonb default '{}') returns uuid
  language sql security invoker set search_path = '' as $$ select app.owner_save_member(p_market_id, p_email, p_name, p_title, p_permissions) $$;
revoke execute on function public.my_market_access(), public.market_module_settings(uuid), public.owner_set_module(uuid, text, boolean),
  public.owner_save_member(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.my_market_access(), public.market_module_settings(uuid), public.owner_set_module(uuid, text, boolean),
  public.owner_save_member(uuid, text, text, text, jsonb) to authenticated;
