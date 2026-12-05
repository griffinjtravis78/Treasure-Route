-- Featured (sponsored) ads: sold to Markets, Storefronts and Stops; house ads fill empty slots.
create table public.ads (
  id uuid primary key default gen_random_uuid(),
  owner_type text not null check (owner_type in ('market','storefront','stop','house')),
  market_id uuid references public.markets(id) on delete cascade,
  storefront_id uuid references public.storefronts(id) on delete cascade,
  stop_id uuid references public.stops(id) on delete cascade,
  headline text not null check (char_length(headline) <= 60),
  body text check (char_length(body) <= 140),
  image_url text,
  link text,                                  -- in-app path like /market/<id>, or https:// link
  area_lat double precision, area_lng double precision,
  radius_mi integer not null default 50 check (radius_mi between 5 and 500),
  starts_on date not null default current_date,
  ends_on date not null,
  plan text not null default 'week' check (plan in ('week','month','season','house','comp')),
  price_cents integer not null default 0 check (price_cents >= 0),
  paid boolean not null default false,
  status text not null default 'pending' check (status in ('pending','approved','rejected','paused')),
  review_note text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on)
);
alter table public.ads enable row level security;
-- Shoppers see only live ads: approved, paid (or house), in their dates.
create policy "anyone reads live ads" on public.ads for select to anon, authenticated
  using (status = 'approved' and (paid or owner_type = 'house') and current_date between starts_on and ends_on);
create policy "admins read all ads" on public.ads for select to authenticated using ((select app.is_admin()));
create policy "admins add ads" on public.ads for insert to authenticated with check ((select app.is_admin()));
create policy "admins edit ads" on public.ads for update to authenticated using ((select app.is_admin())) with check ((select app.is_admin()));
grant select on public.ads to anon, authenticated;
grant insert, update on public.ads to authenticated;

create table public.ad_stats (
  ad_id uuid not null references public.ads(id) on delete cascade,
  day date not null default current_date,
  views integer not null default 0, clicks integer not null default 0, route_adds integer not null default 0,
  primary key (ad_id, day)
);
alter table public.ad_stats enable row level security;
create policy "admins read ad stats" on public.ad_stats for select to authenticated using ((select app.is_admin()));
grant select on public.ad_stats to authenticated;

create or replace function app.ad_event(p_ad_id uuid, p_kind text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_kind not in ('view','click','route') then return; end if;
  if not exists (select 1 from public.ads where id = p_ad_id and status = 'approved') then return; end if;
  insert into public.ad_stats (ad_id, day, views, clicks, route_adds)
    values (p_ad_id, current_date, (p_kind = 'view')::int, (p_kind = 'click')::int, (p_kind = 'route')::int)
    on conflict (ad_id, day) do update set
      views = public.ad_stats.views + (p_kind = 'view')::int,
      clicks = public.ad_stats.clicks + (p_kind = 'click')::int,
      route_adds = public.ad_stats.route_adds + (p_kind = 'route')::int;
end $$;
revoke all on function app.ad_event(uuid, text) from public, anon, authenticated;
grant execute on function app.ad_event(uuid, text) to anon, authenticated;
create function public.ad_event(p_ad_id uuid, p_kind text) returns void
  language sql security invoker set search_path = '' as $$ select app.ad_event(p_ad_id, p_kind) $$;
revoke execute on function public.ad_event(uuid, text) from public, anon, authenticated;
grant execute on function public.ad_event(uuid, text) to anon, authenticated;

-- Seed: two house ads and one demo paid ad.
insert into public.ads (owner_type, headline, body, link, ends_on, plan, status, radius_mi) values
  ('house', 'Own a flea market or antique mall?', 'Claim your free listing and send Saturday shoppers down every aisle. 3 months free.', '/owner/market', current_date + 365, 'house', 'approved', 500),
  ('house', 'Feed the treasure hunters', 'Become a Stop Along the Way: donate a gift certificate, get on the map.', '/legal/stops-agreement', current_date + 365, 'house', 'approved', 500);
insert into public.ads (owner_type, storefront_id, market_id, headline, body, link, area_lat, area_lng, radius_mi, ends_on, plan, price_cents, paid, status)
  values ('storefront', 'c0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
    'Rusty Rooster Vintage: 20% off enamelware', 'Booth 12 at Route 66 Relics Market. Farmhouse finds and old signs.',
    '/storefront/c0000000-0000-4000-8000-000000000001', 37.0842, -94.5133, 50, current_date + 30, 'month', 3000, true, 'approved');
