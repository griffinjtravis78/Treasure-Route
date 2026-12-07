-- Pricing guide and benchmarks (module 'pricing').
-- What similar items actually sold for at this Market (from completed checkout sales), category trends,
-- and Treasure Route network benchmarks. Network figures only show when at least 3 Markets and 20 sales stand behind them,
-- so no single Market's numbers can be picked out. Vendor names are never shown.

insert into public.features (key, name, description, status) values
  ('pricing', 'Pricing guide', 'What similar items sold for at your Market, how fast they sold, category trends, and network benchmarks across Treasure Route Markets.', 'admins');

alter table public.vm_settings add column if not exists pricing_vendor_access boolean not null default false;

create index if not exists vm_items_market_category on public.vm_items (market_id, category);

-- Who can look prices up here: team with Pricing: View, or a vendor at this Market when the Market allows it.
create or replace function app.can_price_guide(p_market_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.can(p_market_id, 'pricing', 'view')
      or (app.module_on('pricing', p_market_id) and app.is_vendor_at(p_market_id)
          and coalesce((select pricing_vendor_access from public.vm_settings where market_id = p_market_id), false))
$$;

-- One row per sold unit-price at a Market, last 24 months.
create or replace function app.sold_prices(p_market_id uuid) returns table (title text, category text, tag_cents int, sold_cents int, sold_at timestamptz, days int)
language sql stable security definer set search_path = '' as $$
  select i.title, coalesce(nullif(trim(i.category), ''), 'Uncategorized'), i.price_cents, (sl.line_cents / greatest(sl.qty, 1))::int, s.sold_at,
         greatest(((s.sold_at at time zone 'America/Chicago')::date - (i.created_at at time zone 'America/Chicago')::date), 0)
  from public.vm_sale_lines sl join public.vm_sales s on s.id = sl.sale_id join public.vm_items i on i.id = sl.item_id
  where sl.market_id = p_market_id and s.status = 'completed' and s.sold_at > now() - interval '24 months'
$$;

create or replace function app.price_search(p_market_id uuid, p_query text, p_category text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_words text[]; v jsonb;
begin
  if not app.can_price_guide(p_market_id) then raise exception 'The pricing guide is not available to you here'; end if;
  select coalesce(array_agg(w), '{}') into v_words from unnest(regexp_split_to_array(lower(coalesce(p_query, '')), '[^a-z0-9]+')) w where length(w) >= 3;
  if cardinality(v_words) = 0 and coalesce(p_category, '') = '' then raise exception 'Type at least one word of 3 letters or more'; end if;
  with m as (
    select * from app.sold_prices(p_market_id) sp
    where (coalesce(p_category, '') = '' or sp.category = p_category)
      and not exists (select 1 from unnest(v_words) w where position(w in lower(sp.title)) = 0))
  select jsonb_build_object(
    'count', (select count(*) from m),
    'median_cents', (select percentile_cont(0.5) within group (order by sold_cents)::int from m),
    'p25_cents', (select percentile_cont(0.25) within group (order by sold_cents)::int from m),
    'p75_cents', (select percentile_cont(0.75) within group (order by sold_cents)::int from m),
    'median_days', (select percentile_cont(0.5) within group (order by days)::int from m),
    'avg_off_pct', (select round(avg(case when tag_cents > 0 then 100.0 * (tag_cents - sold_cents) / tag_cents end), 1) from m),
    'examples', (select coalesce(jsonb_agg(jsonb_build_object('title', title, 'category', category, 'tag_cents', tag_cents, 'sold_cents', sold_cents, 'sold_at', sold_at, 'days', days) order by sold_at desc), '[]')
                 from (select * from m order by sold_at desc limit 12) x)) into v;
  return v;
end $$;

create or replace function app.price_categories(p_market_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if not app.can_price_guide(p_market_id) then raise exception 'The pricing guide is not available to you here'; end if;
  with sold as (select * from app.sold_prices(p_market_id) where sold_at > now() - interval '180 days'),
  floor as (select coalesce(nullif(trim(category), ''), 'Uncategorized') category, count(*) n, sum(price_cents * quantity) value_cents,
                   percentile_cont(0.5) within group (order by (now()::date - created_at::date))::int median_age
            from public.vm_items where market_id = p_market_id and status = 'available' group by 1),
  agg as (select category, count(*) n, percentile_cont(0.5) within group (order by sold_cents)::int median_cents,
                 percentile_cont(0.5) within group (order by days)::int median_days, sum(sold_cents) total_cents,
                 round(avg(case when tag_cents > 0 then 100.0 * (tag_cents - sold_cents) / tag_cents end), 1) avg_off_pct
          from sold group by category)
  select coalesce(jsonb_agg(jsonb_build_object('category', coalesce(a.category, f.category), 'sold', coalesce(a.n, 0), 'median_cents', a.median_cents,
    'median_days', a.median_days, 'total_cents', coalesce(a.total_cents, 0), 'avg_off_pct', a.avg_off_pct, 'on_floor', coalesce(f.n, 0),
    'floor_value_cents', coalesce(f.value_cents, 0), 'floor_median_age', f.median_age,
    'sell_through_pct', case when coalesce(a.n, 0) + coalesce(f.n, 0) > 0 then round(100.0 * coalesce(a.n, 0) / (coalesce(a.n, 0) + coalesce(f.n, 0))) end)
    order by coalesce(a.total_cents, 0) desc), '[]') into v
  from agg a full join floor f on f.category = a.category;
  return v;
end $$;

-- Network benchmarks: by category across all Markets, only where 3+ Markets and 20+ sales stand behind the figure.
create or replace function app.price_benchmarks(p_market_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if not app.can_price_guide(p_market_id) then raise exception 'The pricing guide is not available to you here'; end if;
  with all_sold as (
    select sl.market_id, lower(coalesce(nullif(trim(i.category), ''), 'uncategorized')) cat, (sl.line_cents / greatest(sl.qty, 1))::int sold_cents,
           greatest((s.sold_at::date - i.created_at::date), 0) days
    from public.vm_sale_lines sl join public.vm_sales s on s.id = sl.sale_id join public.vm_items i on i.id = sl.item_id
    where s.status = 'completed' and s.sold_at > now() - interval '12 months'),
  net as (select cat, count(distinct market_id) markets, count(*) n, percentile_cont(0.5) within group (order by sold_cents)::int median_cents,
                 percentile_cont(0.25) within group (order by sold_cents)::int p25_cents, percentile_cont(0.75) within group (order by sold_cents)::int p75_cents,
                 percentile_cont(0.5) within group (order by days)::int median_days
          from all_sold group by cat having count(distinct market_id) >= 3 and count(*) >= 20),
  mine as (select cat, count(*) n, percentile_cont(0.5) within group (order by sold_cents)::int median_cents, percentile_cont(0.5) within group (order by days)::int median_days
           from all_sold where market_id = p_market_id group by cat)
  select coalesce(jsonb_agg(jsonb_build_object('category', initcap(n.cat), 'markets', n.markets, 'sales', n.n, 'median_cents', n.median_cents, 'p25_cents', n.p25_cents, 'p75_cents', n.p75_cents,
    'median_days', n.median_days, 'my_sales', coalesce(m.n, 0), 'my_median_cents', m.median_cents, 'my_median_days', m.median_days) order by n.n desc), '[]') into v
  from net n left join mine m on m.cat = n.cat;
  return v;
end $$;

create or replace function app.pricing_settings(p_market_id uuid, p_vendor_access boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.can(p_market_id, 'pricing', 'manage') then raise exception 'You need Pricing guide: Manage'; end if;
  insert into public.vm_settings (market_id) values (p_market_id) on conflict do nothing;
  update public.vm_settings set pricing_vendor_access = p_vendor_access where market_id = p_market_id;
end $$;

-- Vendors find out whether their Market lets them use the guide.
do $$
declare r record; def text;
begin
  for r in select * from (values
    ('my_vendor_records', $a$'audits_on', app.module_on('audits', v.market_id)$a$, $b$'audits_on', app.module_on('audits', v.market_id), 'pricing_on', app.can_price_guide(v.market_id)$b$),
    ('my_market_access', $a$'gate','intake']$a$, $b$'gate','intake','pricing']$b$),
    ('owner_save_member', $a$'gate','intake')$a$, $b$'gate','intake','pricing')$b$)
  ) as t(fn, old, new) loop
    select pg_get_functiondef(p.oid) into def from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname = r.fn;
    if def is null or position(r.old in def) = 0 then raise exception 'Text not found in app.%: %', r.fn, left(r.old, 40); end if;
    execute replace(def, r.old, r.new);
  end loop;
end $$;

drop policy "team: read settings" on public.vm_settings;
create policy "team: read settings" on public.vm_settings for select to authenticated
  using (app.can(market_id, 'checkout', 'view') or app.can(market_id, 'inventory', 'view') or app.can(market_id, 'holds', 'view') or app.can(market_id, 'gate', 'view') or app.can(market_id, 'pricing', 'view'));

revoke execute on function app.can_price_guide(uuid), app.sold_prices(uuid), app.price_search(uuid, text, text), app.price_categories(uuid), app.price_benchmarks(uuid), app.pricing_settings(uuid, boolean) from public, anon;
grant execute on function app.can_price_guide(uuid), app.price_search(uuid, text, text), app.price_categories(uuid), app.price_benchmarks(uuid), app.pricing_settings(uuid, boolean) to authenticated;
create function public.price_search(p_market_id uuid, p_query text, p_category text default null) returns jsonb language sql security invoker set search_path = '' as $$ select app.price_search(p_market_id, p_query, p_category) $$;
create function public.price_categories(p_market_id uuid) returns jsonb language sql security invoker set search_path = '' as $$ select app.price_categories(p_market_id) $$;
create function public.price_benchmarks(p_market_id uuid) returns jsonb language sql security invoker set search_path = '' as $$ select app.price_benchmarks(p_market_id) $$;
create function public.pricing_settings(p_market_id uuid, p_vendor_access boolean) returns void language sql security invoker set search_path = '' as $$ select app.pricing_settings(p_market_id, p_vendor_access) $$;
revoke execute on function public.price_search(uuid, text, text), public.price_categories(uuid), public.price_benchmarks(uuid), public.pricing_settings(uuid, boolean) from public, anon;
grant execute on function public.price_search(uuid, text, text), public.price_categories(uuid), public.price_benchmarks(uuid), public.pricing_settings(uuid, boolean) to authenticated;
