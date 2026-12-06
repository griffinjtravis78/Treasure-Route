-- 1) Provisioning: features can be off, admins only, a pilot list, or on for everyone. The database checks this,
--    so a hidden feature's data cannot be reached even by calling the API directly.
-- 2) Tenancy: each Market is a tenant. Its vendors (and their Storefronts) are sub-tenants: a vendor sees only their own
--    records in that Market; a vendor renting in two Markets is a separate sub-tenant in each.
-- 3) Vendor management v1 (admins only until provisioned): vendors and waitlist, spaces, rental agreements,
--    a rent ledger and vendor documents. Every row belongs to one Market and is walled off by tenant.

-- ---------- provisioning ----------
create table public.features (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{2,40}$'),
  name text not null,
  description text,
  status text not null default 'admins' check (status in ('off','admins','pilot','on')),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);
create table public.feature_grants (
  id uuid primary key default gen_random_uuid(),
  feature_key text not null references public.features(key) on delete cascade,
  market_id uuid references public.markets(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  note text,
  granted_by uuid references public.profiles(id) on delete set null,
  granted_at timestamptz not null default now(),
  check (num_nonnulls(market_id, user_id) = 1)
);
create index on public.feature_grants (feature_key);

-- ---------- tenancy ----------
-- (The vendor sub-tenant check, app.is_vendor_self, is defined after the vm_vendors table below.)
-- Tenant: can the signed-in person manage this Market? Its owner or an admin.
create or replace function app.can_manage_market(p_market_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_admin() or app.owns_market(p_market_id)
$$;


-- Is a feature turned on for this person (and, if given, this Market)?
create or replace function app.has_feature(p_key text, p_market_id uuid default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case f.status
      when 'on' then true
      when 'off' then false
      when 'admins' then app.is_admin()
      when 'pilot' then app.is_admin() or exists (
        select 1 from public.feature_grants g where g.feature_key = f.key and (
          g.user_id = auth.uid()
          or (p_market_id is not null and g.market_id = p_market_id)
          or (p_market_id is null and (g.market_id in (select id from public.markets where owner_id = auth.uid())
                                       or g.market_id in (select s.market_id from public.storefronts s where s.owner_id = auth.uid())))))
    end from public.features f where f.key = p_key), false)
$$;

create or replace function app.my_features() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(key order by key), '{}') from public.features where app.has_feature(key)
$$;

alter table public.features enable row level security;
alter table public.feature_grants enable row level security;
create policy "admins read features" on public.features for select to authenticated using (app.is_admin());
create policy "admins read grants" on public.feature_grants for select to authenticated using (app.is_admin());

-- Admin provisioning controls.
create or replace function app.admin_set_feature(p_key text, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  update public.features set status = p_status, updated_at = now(), updated_by = auth.uid() where key = p_key;
  if not found then raise exception 'Unknown feature'; end if;
  perform app.log('feature_status', null, jsonb_build_object('feature', p_key, 'status', p_status));
end $$;

create or replace function app.admin_grant_feature(p_key text, p_market_id uuid, p_email text, p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_id uuid;
begin
  perform app.require_admin();
  if p_email is not null and trim(p_email) <> '' then
    select id into v_user from public.profiles where lower(email) = lower(trim(p_email));
    if v_user is null then raise exception 'No Treasure Route account uses that email yet'; end if;
  end if;
  insert into public.feature_grants (feature_key, market_id, user_id, note, granted_by)
    values (p_key, p_market_id, v_user, nullif(trim(p_note), ''), auth.uid()) returning id into v_id;
  perform app.log('feature_grant', null, jsonb_build_object('feature', p_key, 'market_id', p_market_id, 'user_id', v_user));
  return v_id;
end $$;

create or replace function app.admin_revoke_grant(p_grant_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  delete from public.feature_grants where id = p_grant_id;
  perform app.log('feature_revoke', null, jsonb_build_object('grant_id', p_grant_id));
end $$;

-- Everyone with elevated access in one list, for the admin's across-the-board review.
create or replace function app.admin_access_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_admin();
  return jsonb_build_object(
    'admins', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', trim(coalesce(first_name,'') || ' ' || coalesce(last_name,'')), 'email', email) order by email), '[]') from public.profiles where is_admin),
    'markets', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'city', m.city, 'status', m.status,
        'owner', (select email from public.profiles where id = m.owner_id),
        'staff', (select count(*) from public.market_staff s where s.market_id = m.id),
        'storefronts', (select count(*) from public.storefronts s where s.market_id = m.id and s.status = 'active'),
        'vendor_records', (select count(*) from public.vm_vendors v where v.market_id = m.id),
        'features', (select coalesce(jsonb_agg(f.key order by f.key), '[]') from public.features f where f.status = 'on'
                     or (f.status = 'pilot' and exists (select 1 from public.feature_grants g where g.feature_key = f.key and g.market_id = m.id))))
        order by m.name), '[]') from public.markets m where m.owner_id is not null),
    'grants', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'feature', g.feature_key, 'note', g.note, 'granted_at', g.granted_at,
        'target', coalesce((select 'Market: ' || name from public.markets where id = g.market_id),
                           (select 'Person: ' || email from public.profiles where id = g.user_id))) order by g.granted_at desc), '[]') from public.feature_grants g)
  );
end $$;

insert into public.features (key, name, description, status) values
  ('vendor_mgmt', 'Vendor management', 'Vendors and waitlist, booth spaces, rental agreements, rent ledger and vendor documents for Markets.', 'admins');

-- ---------- vendor management ----------
create table public.vm_vendors (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  business_name text check (char_length(business_name) <= 120),
  email text check (char_length(email) <= 160),
  phone text check (char_length(phone) <= 40),
  storefront_id uuid references public.storefronts(id) on delete set null,
  status text not null default 'active' check (status in ('applicant','waitlist','active','former')),
  categories text check (char_length(categories) <= 200),
  waitlist_since date,
  notes text check (char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.vm_vendors (market_id, status);
-- Sub-tenant: is the signed-in person this vendor (through the Storefront linked to the vendor record)?
create or replace function app.is_vendor_self(p_vendor_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.vm_vendors v join public.storefronts s on s.id = v.storefront_id
                 where v.id = p_vendor_id and s.owner_id = auth.uid())
$$;

create table public.vm_spaces (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 40),
  kind text not null default 'booth' check (kind in ('booth','case','shelf','wall','outdoor','other')),
  size text check (char_length(size) <= 40),
  monthly_rate_cents integer not null default 0 check (monthly_rate_cents >= 0),
  status text not null default 'available' check (status in ('available','held','inactive')),
  notes text check (char_length(notes) <= 500),
  unique (market_id, label)
);

create table public.vm_agreements (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets(id) on delete cascade,
  vendor_id uuid not null references public.vm_vendors(id) on delete cascade,
  space_id uuid references public.vm_spaces(id) on delete set null,
  start_on date not null,
  end_on date,
  rent_cents integer not null check (rent_cents >= 0),
  billing_day integer not null default 1 check (billing_day between 1 and 28),
  deposit_cents integer not null default 0 check (deposit_cents >= 0),
  commission_pct numeric(5,2) not null default 0 check (commission_pct between 0 and 100),
  late_fee_cents integer not null default 0 check (late_fee_cents >= 0),
  status text not null default 'active' check (status in ('active','ended')),
  terms text check (char_length(terms) <= 4000),
  created_at timestamptz not null default now(),
  check (end_on is null or end_on >= start_on)
);
create index on public.vm_agreements (market_id, status);
-- One active agreement per space at a time.
create unique index vm_one_active_per_space on public.vm_agreements (space_id) where status = 'active' and space_id is not null;

create table public.vm_ledger (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets(id) on delete cascade,
  vendor_id uuid not null references public.vm_vendors(id) on delete cascade,
  agreement_id uuid references public.vm_agreements(id) on delete set null,
  entry_on date not null default current_date,
  kind text not null check (kind in ('rent','late_fee','other_charge','payment','credit')),
  amount_cents integer not null check (amount_cents > 0),
  method text check (method in ('cash','check','card','transfer','other')),
  period text check (period ~ '^\d{4}-\d{2}$'),
  memo text check (char_length(memo) <= 300),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index on public.vm_ledger (market_id, vendor_id, entry_on);
-- Rent is posted once per agreement per month.
create unique index vm_one_rent_per_period on public.vm_ledger (agreement_id, period) where kind = 'rent';

create table public.vm_documents (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets(id) on delete cascade,
  vendor_id uuid not null references public.vm_vendors(id) on delete cascade,
  kind text not null check (kind in ('sales_tax_permit','insurance','business_license','id','agreement','other')),
  reference text check (char_length(reference) <= 120),
  expires_on date,
  notes text check (char_length(notes) <= 500),
  created_at timestamptz not null default now()
);
create index on public.vm_documents (market_id, expires_on);

-- Balances per vendor: charges minus payments and credits. Runs with the reader's own permissions.
create view public.vm_balances with (security_invoker = true) as
  select l.market_id, l.vendor_id,
    sum(case when l.kind in ('rent','late_fee','other_charge') then l.amount_cents else -l.amount_cents end)::integer as balance_cents,
    max(l.entry_on) filter (where l.kind = 'payment') as last_payment_on
  from public.vm_ledger l group by l.market_id, l.vendor_id;

-- Same rule on every vendor management table: the feature must be on for this Market, and the person must manage it.
do $$
declare t text;
begin
  foreach t in array array['vm_vendors','vm_spaces','vm_agreements','vm_ledger','vm_documents'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format($p$create policy "tenant managers with vendor management" on public.%I for all to authenticated
      using (app.has_feature('vendor_mgmt', market_id) and app.can_manage_market(market_id))
      with check (app.has_feature('vendor_mgmt', market_id) and app.can_manage_market(market_id))$p$, t);
    -- Vendors read their own agreements, ledger and documents; the vendor record itself holds the Market's private notes.
    if t not in ('vm_spaces','vm_vendors') then
      execute format($p$create policy "vendors read their own records" on public.%I for select to authenticated
        using (app.has_feature('vendor_mgmt', market_id) and app.is_vendor_self(%s))$p$, t, 'vendor_id');
    end if;
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
revoke all on public.vm_balances from anon;
grant select on public.vm_balances to authenticated;

-- An agreement's space must belong to the same Market, and so must its vendor.
create or replace function app.vm_same_market() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v jsonb := to_jsonb(new);
begin
  if (select market_id from public.vm_vendors where id = (v->>'vendor_id')::uuid) is distinct from new.market_id then raise exception 'That vendor belongs to a different Market'; end if;
  if v->>'space_id' is not null and (select market_id from public.vm_spaces where id = (v->>'space_id')::uuid) is distinct from new.market_id then
    raise exception 'That space belongs to a different Market'; end if;
  if v->>'agreement_id' is not null and (select market_id from public.vm_agreements where id = (v->>'agreement_id')::uuid) is distinct from new.market_id then
    raise exception 'That agreement belongs to a different Market'; end if;
  return new;
end $$;
create trigger vm_agreements_same_market before insert or update on public.vm_agreements for each row execute function app.vm_same_market();
create trigger vm_ledger_same_market before insert or update on public.vm_ledger for each row execute function app.vm_same_market();
create trigger vm_documents_same_market before insert or update on public.vm_documents for each row execute function app.vm_same_market();

-- Post one month's rent for every active agreement at a Market (skips any already posted).
create or replace function app.vm_post_rent(p_market_id uuid, p_period text) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer; v_first date;
begin
  if not (app.has_feature('vendor_mgmt', p_market_id) and app.can_manage_market(p_market_id)) then raise exception 'Not allowed'; end if;
  if p_period !~ '^\d{4}-\d{2}$' then raise exception 'Choose a month'; end if;
  v_first := (p_period || '-01')::date;
  insert into public.vm_ledger (market_id, vendor_id, agreement_id, entry_on, kind, amount_cents, period, memo, created_by)
    select a.market_id, a.vendor_id, a.id, v_first + (a.billing_day - 1), 'rent', a.rent_cents, p_period,
           'Rent ' || to_char(v_first, 'Mon YYYY') || coalesce(' · ' || s.label, ''), auth.uid()
    from public.vm_agreements a left join public.vm_spaces s on s.id = a.space_id
    where a.market_id = p_market_id and a.status = 'active' and a.rent_cents > 0
      and a.start_on <= (v_first + interval '1 month - 1 day')::date and (a.end_on is null or a.end_on >= v_first)
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

revoke execute on function app.can_manage_market(uuid), app.is_vendor_self(uuid), app.has_feature(text, uuid), app.my_features(), app.admin_set_feature(text, text),
  app.admin_grant_feature(text, uuid, text, text), app.admin_revoke_grant(uuid), app.admin_access_overview(), app.vm_post_rent(uuid, text) from public, anon;
grant execute on function app.can_manage_market(uuid), app.is_vendor_self(uuid), app.has_feature(text, uuid), app.my_features(), app.admin_set_feature(text, text),
  app.admin_grant_feature(text, uuid, text, text), app.admin_revoke_grant(uuid), app.admin_access_overview(), app.vm_post_rent(uuid, text) to authenticated;
revoke execute on function app.vm_same_market() from public, anon, authenticated;

create function public.my_features() returns text[] language sql security invoker set search_path = '' as $$ select app.my_features() $$;
create function public.admin_set_feature(p_key text, p_status text) returns void language sql security invoker set search_path = '' as $$ select app.admin_set_feature(p_key, p_status) $$;
create function public.admin_grant_feature(p_key text, p_market_id uuid default null, p_email text default null, p_note text default null) returns uuid
  language sql security invoker set search_path = '' as $$ select app.admin_grant_feature(p_key, p_market_id, p_email, p_note) $$;
create function public.admin_revoke_grant(p_grant_id uuid) returns void language sql security invoker set search_path = '' as $$ select app.admin_revoke_grant(p_grant_id) $$;
create function public.admin_access_overview() returns jsonb language sql security invoker set search_path = '' as $$ select app.admin_access_overview() $$;
create function public.vm_post_rent(p_market_id uuid, p_period text) returns integer language sql security invoker set search_path = '' as $$ select app.vm_post_rent(p_market_id, p_period) $$;
revoke execute on function public.my_features(), public.admin_set_feature(text, text), public.admin_grant_feature(text, uuid, text, text),
  public.admin_revoke_grant(uuid), public.admin_access_overview(), public.vm_post_rent(uuid, text) from public, anon, authenticated;
grant execute on function public.my_features(), public.admin_set_feature(text, text), public.admin_grant_feature(text, uuid, text, text),
  public.admin_revoke_grant(uuid), public.admin_access_overview(), public.vm_post_rent(uuid, text) to authenticated;
