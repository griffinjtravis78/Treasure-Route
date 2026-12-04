-- Treasure Route prototype schema
-- Public tables are protected by RLS and explicit grants.
-- Privileged logic lives in the unexposed "app" schema (SECURITY DEFINER, each with auth checks);
-- thin SECURITY INVOKER wrappers in "public" are what the web app calls.

create extension if not exists pgcrypto with schema extensions;
create schema if not exists app;

-- ---------------------------------------------------------------- profiles
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  first_name text, last_name text, email text,
  home_city text, home_state text, home_zip text,
  age_confirmed boolean not null default false,
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);

create or replace function app.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, first_name, last_name)
  values (new.id, new.email,
          new.raw_user_meta_data->>'first_name', new.raw_user_meta_data->>'last_name')
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function app.handle_new_user();

create or replace function app.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select is_admin from public.profiles where id = auth.uid()), false)
$$;

-- ---------------------------------------------------------------- markets
create table public.markets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references public.profiles(id) on delete set null,
  name text not null,
  street text, city text not null, state text not null, zip text,
  website text, email text, phone text,
  lat double precision not null, lng double precision not null,
  sq_ft integer, vendor_count integer, photo_url text,
  status text not null default 'pending' check (status in ('unclaimed','pending','approved','suspended')),
  allow_vendor_sales boolean not null default false,
  qr_code text not null unique default lower(substr(md5(gen_random_uuid()::text), 1, 8)),
  plan text check (plan in ('monthly','annual')),
  subscription_status text not null default 'founding_trial',
  created_at timestamptz not null default now()
);

create table app.market_secrets (
  market_id uuid primary key references public.markets(id) on delete cascade,
  staff_pin_hash text
);

create table public.market_hours (
  market_id uuid references public.markets(id) on delete cascade,
  day smallint check (day between 0 and 6),          -- 0 = Sunday
  open_time time, close_time time,
  closed boolean not null default false,
  primary key (market_id, day)
);

create table public.categories (
  id serial primary key,
  name text not null unique
);

-- ---------------------------------------------------------------- storefronts
create table public.storefronts (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets(id) on delete cascade,
  owner_id uuid references public.profiles(id) on delete set null,
  name text not null,
  booth_number text,
  description text,
  qr_code text not null unique default lower(substr(md5(gen_random_uuid()::text), 1, 8)),
  status text not null default 'active' check (status in ('active','removed')),
  founding boolean not null default true,
  plan text check (plan in ('monthly','annual')),
  subscription_status text not null default 'founding_trial',
  created_at timestamptz not null default now()
);

create table public.storefront_private (
  storefront_id uuid primary key references public.storefronts(id) on delete cascade,
  first_name text, last_name text, email text, phone text,
  sales_tax_number text, ein text
);

create table public.storefront_categories (
  storefront_id uuid references public.storefronts(id) on delete cascade,
  category_id integer references public.categories(id) on delete cascade,
  primary key (storefront_id, category_id)
);

create or replace function app.limit_categories() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.storefront_categories where storefront_id = new.storefront_id) >= 10 then
    raise exception 'A Storefront can choose up to 10 categories';
  end if;
  return new;
end $$;
create trigger storefront_categories_limit before insert on public.storefront_categories
  for each row execute function app.limit_categories();

create table public.products (
  id uuid primary key default gen_random_uuid(),
  storefront_id uuid not null references public.storefronts(id) on delete cascade,
  title text not null, description text,
  price numeric(10,2),
  photo_url text,
  created_at timestamptz not null default now()
);

create or replace function app.limit_products() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.products where storefront_id = new.storefront_id) >= 50 then
    raise exception 'A Storefront can post up to 50 products';
  end if;
  return new;
end $$;
create trigger products_limit before insert on public.products
  for each row execute function app.limit_products();

create table public.permission_codes (
  code text primary key,
  market_id uuid not null references public.markets(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  used_by uuid references public.profiles(id),
  used_at timestamptz
);

-- ---------------------------------------------------------------- offers, reviews, follows
create table public.offers (
  id uuid primary key default gen_random_uuid(),
  storefront_id uuid not null references public.storefronts(id) on delete cascade,
  kind text not null check (kind in ('sale','review_discount','signup_reward')),
  title text not null,
  percent_off integer not null check (percent_off between 1 and 90),
  terms text,
  starts_on date not null default current_date,
  ends_on date,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  market_id uuid references public.markets(id) on delete cascade,
  storefront_id uuid references public.storefronts(id) on delete cascade,
  stars smallint not null check (stars between 1 and 5),
  hidden boolean not null default false,
  updated_at timestamptz not null default now(),
  check ((market_id is null) <> (storefront_id is null))
);
create unique index reviews_one_per_market on public.reviews (user_id, market_id) where market_id is not null;
create unique index reviews_one_per_storefront on public.reviews (user_id, storefront_id) where storefront_id is not null;

create table public.follows (
  user_id uuid references public.profiles(id) on delete cascade,
  storefront_id uuid references public.storefronts(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, storefront_id)
);

create table public.optins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('company','market','storefront')),
  market_id uuid references public.markets(id) on delete cascade,
  storefront_id uuid references public.storefronts(id) on delete cascade,
  created_at timestamptz not null default now()
);
create unique index optins_unique on public.optins (user_id, target_type, coalesce(market_id, storefront_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- ---------------------------------------------------------------- stops along the way
create table public.stops (
  id uuid primary key default gen_random_uuid(),
  name text not null, kind text not null default 'restaurant',
  street text, city text, state text, zip text,
  lat double precision not null, lng double precision not null,
  phone text, website text,
  donation_plan text check (donation_plan in ('monthly','quarterly')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- coupons (wallet)
create table public.coupons (
  id uuid primary key default gen_random_uuid(),
  serial text not null unique,
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('prize','sale','review_discount','signup_reward')),
  title text not null,
  percent_off integer,
  value_text text,
  offer_id uuid references public.offers(id) on delete set null,
  market_id uuid references public.markets(id) on delete set null,      -- where it is honored
  storefront_id uuid references public.storefronts(id) on delete set null,
  stop_id uuid references public.stops(id) on delete set null,
  issued_at timestamptz not null default now(),
  expires_at timestamptz,
  status text not null default 'active' check (status in ('active','redeemed','expired')),
  redeemed_at timestamptz
);

create sequence app.coupon_serial_seq start 1000;
create or replace function app.new_serial(prefix text) returns text
language sql set search_path = '' as $$
  select prefix || '-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('app.coupon_serial_seq')::text, 6, '0')
$$;

-- ---------------------------------------------------------------- games
create table public.games (
  id uuid primary key default gen_random_uuid(),
  game_type text not null default 'treasure_hunt'
    check (game_type in ('treasure_hunt','treasure_route_rally','booth_bingo','passport')),
  game_date date not null,
  status text not null default 'scheduled'
    check (status in ('scheduled','live','paused','cancelled','completed')),
  window_start timestamptz, window_end timestamptz,
  prize_title text,
  require_location boolean not null default true,
  winner_user_id uuid references public.profiles(id),
  winner_storefront_id uuid references public.storefronts(id),
  winner_found_at timestamptz,
  created_at timestamptz not null default now()
);

-- the hidden answer lives outside the API
create table app.game_secrets (
  game_id uuid primary key references public.games(id) on delete cascade,
  winning_storefront_id uuid references public.storefronts(id)
);

create table public.game_hints (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  release_at timestamptz not null,
  text text not null
);

create table public.game_scans (
  id uuid primary key default gen_random_uuid(),
  game_id uuid references public.games(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  market_id uuid references public.markets(id),
  storefront_id uuid references public.storefronts(id),
  scanned_at timestamptz not null default now(),
  result text
);

-- ---------------------------------------------------------------- admin
create table public.admin_log (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid references public.profiles(id),
  action text not null,
  reason text,
  details jsonb,
  created_at timestamptz not null default now()
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  sent_by uuid references public.profiles(id),
  audience text not null,
  audience_detail text,
  channels text[] not null default '{push}',
  title text not null, body text not null,
  scheduled_for timestamptz,
  sent_at timestamptz,
  recipient_count integer,
  created_at timestamptz not null default now()
);

-- in-app inbox: the prototype's stand-in for push and email delivery
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null, body text,
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create table public.saved_routes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  stops jsonb not null,
  created_at timestamptz not null default now()
);

create table public.market_waitlist (
  id uuid primary key default gen_random_uuid(),
  market_name text not null, city text, state text, email text not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- indexes on foreign keys
create index on public.markets (owner_id);
create index on public.storefronts (market_id);
create index on public.storefronts (owner_id);
create index on public.products (storefront_id);
create index on public.offers (storefront_id);
create index on public.reviews (market_id);
create index on public.reviews (storefront_id);
create index on public.coupons (user_id);
create index on public.game_scans (game_id, user_id);
create index on public.notifications (user_id, created_at desc);
create index on public.optins (market_id);
create index on public.optins (storefront_id);
create index on public.permission_codes (market_id);
