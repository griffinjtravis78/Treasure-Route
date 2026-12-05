-- Subscription lifecycle for Markets and Storefronts.
-- Past due: the listing stops showing right away (a Market's booths stay up) and the owner gets a 7-day window.
-- Day 5 and day 6: reminders; day 6 also offers the annual plan with month 13 free.
-- After 7 days: lapsed; coming back means paying the one-time setup fee again ($9.99 Market, $4.99 Storefront,
-- waivable with a Stripe promotion code).

alter table public.markets
  add column if not exists past_due_since timestamptz,
  add column if not exists lapsed_at timestamptz,
  add column if not exists setup_fee_due boolean not null default true,
  add column if not exists notices_sent text[] not null default '{}',
  add column if not exists bonus_month_pending boolean not null default false,
  add column if not exists stripe_customer_id text,
  add column if not exists stripe_subscription_id text;
alter table public.storefronts
  add column if not exists past_due_since timestamptz,
  add column if not exists lapsed_at timestamptz,
  add column if not exists setup_fee_due boolean not null default true,
  add column if not exists notices_sent text[] not null default '{}',
  add column if not exists bonus_month_pending boolean not null default false,
  add column if not exists stripe_customer_id text,
  add column if not exists stripe_subscription_id text;

-- Everyone already on the app joined before the fee existed
update public.markets set setup_fee_due = false;
update public.storefronts set setup_fee_due = false;

alter table public.markets drop constraint if exists markets_subscription_status_check;
alter table public.markets add constraint markets_subscription_status_check
  check (subscription_status in ('founding_trial','trialing','active','past_due','lapsed','canceled'));
alter table public.storefronts drop constraint if exists storefronts_subscription_status_check;
alter table public.storefronts add constraint storefronts_subscription_status_check
  check (subscription_status in ('founding_trial','trialing','active','past_due','lapsed','canceled'));

-- owners must not be able to change these themselves
revoke update (subscription_status, past_due_since, lapsed_at, setup_fee_due, notices_sent, bonus_month_pending, stripe_customer_id, stripe_subscription_id, plan)
  on public.markets, public.storefronts from authenticated, anon;

-- ---------------------------------------------------------------- notices
create or replace function app.billing_notify(p_type text, p_id uuid, p_title text, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid;
begin
  v_owner := case when p_type = 'market' then (select owner_id from public.markets where id = p_id)
                  else (select owner_id from public.storefronts where id = p_id) end;
  if v_owner is not null then
    insert into public.notifications (user_id, title, body) values (v_owner, p_title, p_body);
  end if;
end $$;

-- move one account to a new state, with its notice
create or replace function app.set_billing_state(p_type text, p_id uuid, p_state text, p_plan text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_name text; v_old text; v_portal text;
begin
  if p_state not in ('founding_trial','trialing','active','past_due','lapsed','canceled') then raise exception 'Unknown state %', p_state; end if;
  if p_type = 'market' then
    select name, subscription_status into v_name, v_old from public.markets where id = p_id for update;
  else
    select name, subscription_status into v_name, v_old from public.storefronts where id = p_id for update;
  end if;
  if v_name is null then raise exception 'Not found'; end if;
  v_portal := case when p_type = 'market' then 'Market portal' else 'Storefront portal' end;

  if p_state = 'past_due' and v_old is distinct from 'past_due' then
    if p_type = 'market' then
      update public.markets set subscription_status = 'past_due', past_due_since = now(), notices_sent = '{}' where id = p_id;
    else
      update public.storefronts set subscription_status = 'past_due', past_due_since = now(), notices_sent = '{}' where id = p_id;
    end if;
    perform app.billing_notify(p_type, p_id, v_name || ': payment past due, listing paused',
      'We could not collect your Treasure Route subscription, so ' || v_name || ' is no longer showing to shoppers'
      || case when p_type = 'market' then '. Your booths stay listed.' else '.' end
      || ' Pay within 7 days (by ' || to_char((now() + interval '7 days') at time zone 'America/Chicago', 'Mon FMDD') || ') in your ' || v_portal
      || ' to turn it back on with no setup fee.');
  elsif p_state in ('active','trialing','founding_trial') then
    if p_type = 'market' then
      update public.markets set subscription_status = p_state, past_due_since = null, lapsed_at = null, setup_fee_due = false,
        notices_sent = '{}', plan = coalesce(p_plan, plan) where id = p_id;
    else
      update public.storefronts set subscription_status = p_state, past_due_since = null, lapsed_at = null, setup_fee_due = false,
        notices_sent = '{}', plan = coalesce(p_plan, plan) where id = p_id;
    end if;
    if v_old in ('past_due','lapsed','canceled') then
      perform app.billing_notify(p_type, p_id, v_name || ' is back on Treasure Route', 'Thanks, your payment went through and your listing is showing to shoppers again.');
    end if;
  elsif p_state in ('lapsed','canceled') then
    if p_type = 'market' then
      update public.markets set subscription_status = p_state, lapsed_at = now(), setup_fee_due = true where id = p_id;
    else
      update public.storefronts set subscription_status = p_state, lapsed_at = now(), setup_fee_due = true where id = p_id;
    end if;
    if p_state = 'lapsed' then
      perform app.billing_notify(p_type, p_id, v_name || ': service ended',
        'Your 7-day window to pay has passed, so ' || v_name || '''s Treasure Route service has ended. Your information is saved. '
        || 'You can come back any time from your ' || v_portal || ' by choosing a plan; the one-time setup fee of '
        || case when p_type = 'market' then '$9.99' else '$4.99' end || ' applies again.');
    end if;
  end if;
end $$;

-- runs every hour: reminders on day 5 and day 6, the annual offer on day 6, lapse after day 7
create or replace function app.billing_tick() returns void
language plpgsql security definer set search_path = '' as $$
declare r record; v_annual text; v_deadline text;
begin
  for r in
    select 'market' t, id, name, past_due_since, notices_sent from public.markets where subscription_status = 'past_due' and past_due_since is not null
    union all
    select 'storefront', id, name, past_due_since, notices_sent from public.storefronts where subscription_status = 'past_due' and past_due_since is not null
  loop
    v_deadline := to_char((r.past_due_since + interval '7 days') at time zone 'America/Chicago', 'FMDay, Mon FMDD');
    v_annual := case when r.t = 'market' then '$280' else '$90' end;
    if now() >= r.past_due_since + interval '7 days' then
      perform app.set_billing_state(r.t, r.id, 'lapsed');
    elsif now() >= r.past_due_since + interval '5 days' and not ('day6' = any(r.notices_sent)) then
      perform app.billing_notify(r.t, r.id, r.name || ': last day tomorrow, plus a free month',
        'Your listing is still paused. Pay by ' || v_deadline || ' to keep your service without the setup fee. '
        || 'Special offer, today and tomorrow only: switch to the yearly plan (' || v_annual || ', already 2 months off the monthly price) '
        || 'and we add month 13 free. Find it in your portal under Subscription.');
      if r.t = 'market' then update public.markets set notices_sent = notices_sent || '{day5,day6}' where id = r.id;
      else update public.storefronts set notices_sent = notices_sent || '{day5,day6}' where id = r.id; end if;
    elsif now() >= r.past_due_since + interval '4 days' and not ('day5' = any(r.notices_sent)) then
      perform app.billing_notify(r.t, r.id, r.name || ': 3 days left to keep your listing',
        'Your Treasure Route listing is paused for a missed payment. Pay by ' || v_deadline
        || ' in your portal to turn it back on. After that, a setup fee applies to come back.');
      if r.t = 'market' then update public.markets set notices_sent = notices_sent || '{day5}' where id = r.id;
      else update public.storefronts set notices_sent = notices_sent || '{day5}' where id = r.id; end if;
    end if;
  end loop;
end $$;

select cron.schedule('billing-lifecycle', '7 * * * *', $$select app.billing_tick()$$);

-- admins can move an account by hand (until the Stripe webhook is connected)
create or replace function app.admin_set_billing_state(p_type text, p_id uuid, p_state text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  perform app.set_billing_state(p_type, p_id, p_state);
  perform app.log('billing_' || p_state, p_reason, jsonb_build_object('type', p_type, 'id', p_id));
end $$;

-- called by the Stripe webhook (service role only)
create or replace function app.stripe_billing_event(p_type text, p_id uuid, p_state text, p_plan text, p_customer text, p_subscription text, p_bonus boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_type = 'market' then
    update public.markets set stripe_customer_id = coalesce(p_customer, stripe_customer_id), stripe_subscription_id = coalesce(p_subscription, stripe_subscription_id),
      bonus_month_pending = bonus_month_pending or coalesce(p_bonus, false) where id = p_id;
  else
    update public.storefronts set stripe_customer_id = coalesce(p_customer, stripe_customer_id), stripe_subscription_id = coalesce(p_subscription, stripe_subscription_id),
      bonus_month_pending = bonus_month_pending or coalesce(p_bonus, false) where id = p_id;
  end if;
  if p_state is not null then perform app.set_billing_state(p_type, p_id, p_state, p_plan); end if;
end $$;

create or replace function app.find_billing_target(p_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from public.markets where id = p_id) then 'market'
              when exists (select 1 from public.storefronts where id = p_id) then 'storefront' end
$$;

create or replace function app.find_by_subscription(p_subscription text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select jsonb_build_object('type', 'market', 'id', id) from public.markets where stripe_subscription_id = p_subscription limit 1),
    (select jsonb_build_object('type', 'storefront', 'id', id) from public.storefronts where stripe_subscription_id = p_subscription limit 1))
$$;

create or replace function app.clear_bonus_month(p_type text, p_id uuid) returns void
language sql security definer set search_path = '' as $$
  update public.markets set bonus_month_pending = false where p_type = 'market' and id = p_id;
  update public.storefronts set bonus_month_pending = false where p_type = 'storefront' and id = p_id;
$$;

revoke all on function app.billing_notify(text, uuid, text, text), app.set_billing_state(text, uuid, text, text), app.billing_tick(),
  app.admin_set_billing_state(text, uuid, text, text), app.stripe_billing_event(text, uuid, text, text, text, text, boolean),
  app.find_billing_target(uuid), app.find_by_subscription(text), app.clear_bonus_month(text, uuid) from public, anon, authenticated;
grant execute on function app.admin_set_billing_state(text, uuid, text, text) to authenticated;
grant usage on schema app to service_role;
grant execute on function app.stripe_billing_event(text, uuid, text, text, text, text, boolean), app.find_billing_target(uuid),
  app.find_by_subscription(text), app.clear_bonus_month(text, uuid) to service_role;

create function public.admin_set_billing_state(p_type text, p_id uuid, p_state text, p_reason text default null) returns void
  language sql security invoker set search_path = '' as $$ select app.admin_set_billing_state(p_type, p_id, p_state, p_reason) $$;
revoke execute on function public.admin_set_billing_state(text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.admin_set_billing_state(text, uuid, text, text) to authenticated;

-- webhook wrappers (service role only)
create function public.stripe_billing_event(p_type text, p_id uuid, p_state text, p_plan text, p_customer text, p_subscription text, p_bonus boolean) returns void
  language sql security invoker set search_path = '' as $$ select app.stripe_billing_event(p_type, p_id, p_state, p_plan, p_customer, p_subscription, p_bonus) $$;
create function public.find_billing_target(p_id uuid) returns text language sql security invoker set search_path = '' as $$ select app.find_billing_target(p_id) $$;
create function public.find_by_subscription(p_subscription text) returns jsonb language sql security invoker set search_path = '' as $$ select app.find_by_subscription(p_subscription) $$;
create function public.clear_bonus_month(p_type text, p_id uuid) returns void language sql security invoker set search_path = '' as $$ select app.clear_bonus_month(p_type, p_id) $$;
revoke execute on function public.stripe_billing_event(text, uuid, text, text, text, text, boolean), public.find_billing_target(uuid),
  public.find_by_subscription(text), public.clear_bonus_month(text, uuid) from public, anon, authenticated;
grant execute on function public.stripe_billing_event(text, uuid, text, text, text, text, boolean), public.find_billing_target(uuid),
  public.find_by_subscription(text), public.clear_bonus_month(text, uuid) to service_role;
