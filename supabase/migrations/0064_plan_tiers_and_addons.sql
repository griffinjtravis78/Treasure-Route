-- Market plan tiers (listing, starter, pro, mall) and paid add-ons, recorded by the Stripe webhook.
alter table public.markets add column if not exists plan_tier text not null default 'listing' check (plan_tier in ('listing', 'starter', 'pro', 'mall'));

create table if not exists public.billing_addons (
  id uuid primary key default gen_random_uuid(),
  account_type text not null check (account_type in ('market', 'storefront')),
  account_id uuid not null,
  addon text not null check (addon in ('extra_register', 'extra_location', 'social_pro', 'social_basic', 'migration')),
  quantity integer not null default 1 check (quantity between 1 and 100),
  amount_cents integer,
  status text not null default 'active' check (status in ('active', 'past_due', 'canceled', 'paid')),
  stripe_subscription_id text unique,
  stripe_session_id text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists billing_addons_account_idx on public.billing_addons (account_type, account_id);
alter table public.billing_addons enable row level security;
create policy "owners and admins read add-ons" on public.billing_addons for select to authenticated using (
  app.is_admin()
  or (account_type = 'market' and exists (select 1 from public.markets m where m.id = account_id and m.owner_id = auth.uid()))
  or (account_type = 'storefront' and exists (select 1 from public.storefronts s where s.id = account_id and s.owner_id = auth.uid())));

-- Called by the Stripe webhook (service role only).
create or replace function app.stripe_addon_event(p_type text, p_id uuid, p_addon text, p_quantity integer, p_amount_cents integer,
  p_status text, p_subscription text, p_session text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_subscription is not null and exists (select 1 from public.billing_addons where stripe_subscription_id = p_subscription) then
    update public.billing_addons set status = coalesce(p_status, status), quantity = coalesce(p_quantity, quantity), updated_at = now() where stripe_subscription_id = p_subscription;
    return;
  end if;
  if p_type is null or p_id is null or p_addon is null then return; end if;
  insert into public.billing_addons (account_type, account_id, addon, quantity, amount_cents, status, stripe_subscription_id, stripe_session_id)
    values (p_type, p_id, p_addon, coalesce(p_quantity, 1), p_amount_cents, coalesce(p_status, 'active'), p_subscription, p_session)
    on conflict (stripe_session_id) do nothing;
end $$;
create or replace function public.stripe_addon_event(p_type text, p_id uuid, p_addon text, p_quantity integer, p_amount_cents integer,
  p_status text, p_subscription text, p_session text) returns void language sql set search_path = '' as $$
  select app.stripe_addon_event(p_type, p_id, p_addon, p_quantity, p_amount_cents, p_status, p_subscription, p_session) $$;

create or replace function app.set_plan_tier(p_id uuid, p_tier text) returns void language sql security definer set search_path = '' as $$
  update public.markets set plan_tier = p_tier where id = p_id and p_tier in ('listing', 'starter', 'pro', 'mall') $$;
create or replace function public.set_plan_tier(p_id uuid, p_tier text) returns void language sql set search_path = '' as $$ select app.set_plan_tier(p_id, p_tier) $$;

revoke execute on function app.stripe_addon_event(text, uuid, text, integer, integer, text, text, text), app.set_plan_tier(uuid, text) from public, anon, authenticated;
revoke execute on function public.stripe_addon_event(text, uuid, text, integer, integer, text, text, text), public.set_plan_tier(uuid, text) from public, anon, authenticated;
grant execute on function app.stripe_addon_event(text, uuid, text, integer, integer, text, text, text), app.set_plan_tier(uuid, text) to service_role;
grant execute on function public.stripe_addon_event(text, uuid, text, integer, integer, text, text, text), public.set_plan_tier(uuid, text) to service_role;
grant select on public.billing_addons to authenticated;
