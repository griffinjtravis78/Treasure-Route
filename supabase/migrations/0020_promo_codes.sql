-- Promo codes instead of automatic freebies, so every discount is tracked.
-- Stripe holds the codes for subscriptions and setup fees (entered at checkout).
-- The app holds codes for what Stripe can't do cleanly: a free featured-ad week and the month-13 bonus.

create table public.promo_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9-]{3,30}$'),
  kind text not null check (kind in ('ad_week_free','bonus_month_13')),
  description text,
  campaign text,
  for_type text check (for_type in ('market','storefront')),     -- null: both
  max_redemptions integer check (max_redemptions > 0),
  expires_at timestamptz,
  active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create table public.promo_redemptions (
  id uuid primary key default gen_random_uuid(),
  code_id uuid not null references public.promo_codes(id) on delete cascade,
  account_type text not null check (account_type in ('market','storefront')),
  account_id uuid not null,
  user_id uuid references public.profiles(id) on delete set null,
  ad_id uuid references public.ads(id) on delete set null,
  redeemed_at timestamptz not null default now(),
  unique (code_id, account_type, account_id)
);
create index on public.promo_redemptions (code_id);
alter table public.promo_codes enable row level security;
alter table public.promo_redemptions enable row level security;
create policy "admins read codes" on public.promo_codes for select to authenticated using ((select app.is_admin()));
create policy "admins read redemptions" on public.promo_redemptions for select to authenticated using ((select app.is_admin()));
grant select on public.promo_codes, public.promo_redemptions to authenticated;

-- check and use a code for one account; raises a friendly error if it can't be used
create or replace function app.use_promo(p_code text, p_kind text, p_type text, p_id uuid, p_ad uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c public.promo_codes; v_id uuid;
begin
  select * into c from public.promo_codes where code = upper(trim(p_code)) for update;
  if not found or not c.active or c.kind <> p_kind then raise exception 'That code is not valid here'; end if;
  if c.expires_at is not null and c.expires_at < now() then raise exception 'That code has expired'; end if;
  if c.for_type is not null and c.for_type <> p_type then raise exception 'That code is for % accounts', case c.for_type when 'market' then 'Market' else 'Storefront' end; end if;
  if c.max_redemptions is not null and (select count(*) from public.promo_redemptions where code_id = c.id) >= c.max_redemptions then
    raise exception 'That code has been used up'; end if;
  insert into public.promo_redemptions (code_id, account_type, account_id, user_id, ad_id) values (c.id, p_type, p_id, auth.uid(), p_ad)
    on conflict (code_id, account_type, account_id) do nothing returning id into v_id;
  if v_id is null then raise exception 'You already used that code'; end if;
  return v_id;
end $$;

-- featured ads: the free week now comes from a code, not automatically
drop function if exists public.request_ad(text, uuid, text, text, text, text, integer, date);
drop function if exists app.request_ad(text, uuid, text, text, text, text, integer, date);
create or replace function app.request_ad(p_type text, p_owner_id uuid, p_headline text, p_body text, p_image_url text, p_plan text, p_radius integer, p_start date, p_code text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_lat double precision; v_lng double precision; v_market uuid; v_link text; v_free boolean := false; v_red uuid;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  if p_plan not in ('week','month','season') then raise exception 'Choose 7, 30 or 90 days'; end if;
  if p_start < current_date then raise exception 'Choose a start date from today on'; end if;
  if p_image_url is not null and p_image_url not like '%/storage/v1/object/public/ad-images/%' then raise exception 'Upload the photo here'; end if;
  if p_type = 'market' then
    if not app.owns_market(p_owner_id) then raise exception 'You can only advertise your own Market'; end if;
    select lat, lng into v_lat, v_lng from public.markets where id = p_owner_id;
    v_market := p_owner_id; v_link := '/market/' || p_owner_id;
  elsif p_type = 'storefront' then
    if not app.owns_storefront(p_owner_id) then raise exception 'You can only advertise your own booth'; end if;
    select s.market_id, m.lat, m.lng into v_market, v_lat, v_lng from public.storefronts s join public.markets m on m.id = s.market_id where s.id = p_owner_id;
    v_link := '/storefront/' || p_owner_id;
  else raise exception 'Unknown advertiser type'; end if;

  if nullif(trim(coalesce(p_code, '')), '') is not null then
    if p_plan <> 'week' then raise exception 'Free-week codes work with the 7-day length'; end if;
    v_red := app.use_promo(p_code, 'ad_week_free', p_type, p_owner_id);
    v_free := true;
  end if;

  insert into public.ads (owner_type, market_id, storefront_id, headline, body, image_url, link, area_lat, area_lng, radius_mi,
      starts_on, ends_on, plan, price_cents, paid, status, created_by, review_note)
    values (p_type, v_market, case when p_type = 'storefront' then p_owner_id end, left(p_headline, 60), left(p_body, 140), p_image_url, v_link,
      v_lat, v_lng, coalesce(p_radius, 50), p_start,
      p_start + (case p_plan when 'week' then 7 when 'month' then 30 else 90 end) - 1,
      case when v_free then 'comp' else p_plan end,
      case when v_free then 0 else app.ad_price_cents(p_type, p_plan) end, v_free, 'pending', auth.uid(),
      case when v_free then 'Free week code ' || upper(trim(p_code)) end)
    returning id into v_id;
  if v_red is not null then update public.promo_redemptions set ad_id = v_id where id = v_red; end if;
  insert into public.notifications (user_id, title, body)
    select id, 'New featured ad request', left(p_headline, 60) || case when v_free then ' (free week code)' else '' end from public.profiles where is_admin;
  return v_id;
end $$;

-- a rejected free-week ad gives the code back
create or replace function app.ads_free_week_back() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'rejected' and old.status is distinct from 'rejected' and new.plan = 'comp' then
    delete from public.promo_redemptions where ad_id = new.id;
  end if;
  return new;
end $$;

-- invoice note for a code-paid ad
create or replace function app.ad_invoice_note(p_ad uuid) returns text
language sql stable security definer set search_path = '' as $$
  select 'Paid with promo code ' || c.code || '.' from public.promo_redemptions r join public.promo_codes c on c.id = r.code_id where r.ad_id = p_ad limit 1
$$;
do $f$ declare src text; begin
  src := pg_get_functiondef('app.ad_invoice_trg()'::regprocedure);
  src := replace(src, $q$case when new.price_cents = 0 then 'Welcome offer: first featured week free for new Markets.' end$q$,
                      $q$case when new.price_cents = 0 then coalesce(app.ad_invoice_note(new.id), 'No charge.') end$q$);
  execute src;
end $f$;

-- the day-6 month-13 offer: the owner enters the code, then buys the yearly plan
create or replace function app.redeem_bonus_month(p_type text, p_id uuid, p_code text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_state text;
begin
  perform app.require_owner(p_type, p_id);
  v_state := case when p_type = 'market' then (select subscription_status from public.markets where id = p_id)
                  else (select subscription_status from public.storefronts where id = p_id) end;
  if v_state <> 'past_due' then raise exception 'This offer is for accounts with a payment due'; end if;
  perform app.use_promo(p_code, 'bonus_month_13', p_type, p_id);
  if p_type = 'market' then update public.markets set bonus_month_pending = true where id = p_id;
  else update public.storefronts set bonus_month_pending = true where id = p_id; end if;
end $$;

-- admin: make and switch off codes
create or replace function app.admin_create_promo(p_code text, p_kind text, p_description text, p_campaign text, p_for_type text, p_max integer, p_expires date) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  insert into public.promo_codes (code, kind, description, campaign, for_type, max_redemptions, expires_at, created_by)
    values (upper(trim(p_code)), p_kind, nullif(trim(p_description), ''), nullif(trim(p_campaign), ''), nullif(p_for_type, ''), p_max,
            case when p_expires is not null then (p_expires + 1)::timestamp at time zone 'America/Chicago' end, auth.uid());
  perform app.log('promo_created', null, jsonb_build_object('code', upper(trim(p_code)), 'kind', p_kind));
exception when unique_violation then raise exception 'That code already exists';
          when check_violation then raise exception 'Codes are 3 to 30 letters, numbers or dashes';
end $$;
create or replace function app.admin_set_promo_active(p_id uuid, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  update public.promo_codes set active = p_active where id = p_id;
end $$;

-- starter codes
insert into public.promo_codes (code, kind, description, campaign, for_type) values
  ('WELCOMEAD', 'ad_week_free', 'First 7-day featured ad free for a new Market', 'welcome', 'market'),
  ('YEAR13', 'bonus_month_13', 'Day-6 offer: yearly plan with month 13 free', 'win-back', null);

-- day-6 notice now gives the code
do $f$ declare src text; begin
  src := pg_get_functiondef('app.billing_tick()'::regprocedure);
  src := replace(src, $q$'and we add month 13 free. Find it in your portal under Subscription.'$q$,
                      $q$'and we add month 13 free. Enter code YEAR13 in your portal under Subscription.'$q$);
  execute src;
end $f$;

alter table public.markets drop column if exists free_ad_used;

revoke all on function app.use_promo(text, text, text, uuid, uuid), app.request_ad(text, uuid, text, text, text, text, integer, date, text),
  app.ad_invoice_note(uuid), app.redeem_bonus_month(text, uuid, text), app.admin_create_promo(text, text, text, text, text, integer, date),
  app.admin_set_promo_active(uuid, boolean) from public, anon, authenticated;
grant execute on function app.request_ad(text, uuid, text, text, text, text, integer, date, text), app.redeem_bonus_month(text, uuid, text),
  app.admin_create_promo(text, text, text, text, text, integer, date), app.admin_set_promo_active(uuid, boolean) to authenticated;

create function public.request_ad(p_type text, p_owner_id uuid, p_headline text, p_body text, p_image_url text, p_plan text, p_radius integer, p_start date, p_code text default null) returns uuid
  language sql security invoker set search_path = '' as $$ select app.request_ad(p_type, p_owner_id, p_headline, p_body, p_image_url, p_plan, p_radius, p_start, p_code) $$;
create function public.redeem_bonus_month(p_type text, p_id uuid, p_code text) returns void
  language sql security invoker set search_path = '' as $$ select app.redeem_bonus_month(p_type, p_id, p_code) $$;
create function public.admin_create_promo(p_code text, p_kind text, p_description text default null, p_campaign text default null, p_for_type text default null, p_max integer default null, p_expires date default null) returns void
  language sql security invoker set search_path = '' as $$ select app.admin_create_promo(p_code, p_kind, p_description, p_campaign, p_for_type, p_max, p_expires) $$;
create function public.admin_set_promo_active(p_id uuid, p_active boolean) returns void
  language sql security invoker set search_path = '' as $$ select app.admin_set_promo_active(p_id, p_active) $$;
revoke execute on function public.request_ad(text, uuid, text, text, text, text, integer, date, text), public.redeem_bonus_month(text, uuid, text),
  public.admin_create_promo(text, text, text, text, text, integer, date), public.admin_set_promo_active(uuid, boolean) from public, anon, authenticated;
grant execute on function public.request_ad(text, uuid, text, text, text, text, integer, date, text), public.redeem_bonus_month(text, uuid, text),
  public.admin_create_promo(text, text, text, text, text, integer, date), public.admin_set_promo_active(uuid, boolean) to authenticated;
