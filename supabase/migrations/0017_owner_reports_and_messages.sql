-- Owner reports and weekly customer messages for Markets and Storefronts.
-- Who an owner can reach: shoppers who scanned one of their QR codes, followed, or signed up,
-- and have not turned that sender off. Markets reach shoppers who scanned any booth in the Market.
-- Owners never see shopper emails or phone numbers: messages go out through Treasure Route.

-- 1. Shopper-wide switch for messages from Markets and booths
alter table public.profiles add column if not exists seller_messages boolean not null default true;
grant update (seller_messages) on public.profiles to authenticated;

-- 2. Remember who a shopper turned off, so a later scan does not sign them up again
create table public.optouts (
  user_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('market','storefront')),
  target_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (user_id, target_type, target_id)
);
alter table public.optouts enable row level security;
create policy "own optouts" on public.optouts for select to authenticated using (user_id = (select auth.uid()));
grant select on public.optouts to authenticated;

create or replace function app.optin_removed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.target_type in ('market','storefront') then
    insert into public.optouts (user_id, target_type, target_id)
      values (old.user_id, old.target_type, coalesce(old.market_id, old.storefront_id))
      on conflict do nothing;
  end if;
  return old;
end $$;
create trigger optins_remember_optout after delete on public.optins
  for each row execute function app.optin_removed();

-- choosing to sign up again clears the opt-out
create or replace function app.optin_added() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.optouts where user_id = new.user_id and target_type = new.target_type
    and target_id = coalesce(new.market_id, new.storefront_id);
  return new;
end $$;
create trigger optins_clear_optout after insert on public.optins
  for each row execute function app.optin_added();

-- 3. A scan signs the shopper up for that booth and its Market (agreed at account creation),
--    unless they turned that sender off.
create or replace function app.scan_optin() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_market uuid;
begin
  if new.storefront_id is not null then
    if not exists (select 1 from public.optouts where user_id = new.user_id and target_type = 'storefront' and target_id = new.storefront_id) then
      insert into public.optins (user_id, target_type, storefront_id) values (new.user_id, 'storefront', new.storefront_id) on conflict do nothing;
    end if;
  end if;
  v_market := coalesce(new.market_id, (select market_id from public.storefronts where id = new.storefront_id));
  if v_market is not null and not exists (select 1 from public.optouts where user_id = new.user_id and target_type = 'market' and target_id = v_market) then
    insert into public.optins (user_id, target_type, market_id) values (new.user_id, 'market', v_market) on conflict do nothing;
  end if;
  return new;
end $$;
create trigger game_scans_optin after insert on public.game_scans
  for each row execute function app.scan_optin();

-- 4. Owner messages
create table public.seller_messages (
  id uuid primary key default gen_random_uuid(),
  sender_type text not null check (sender_type in ('market','storefront')),
  market_id uuid references public.markets(id) on delete cascade,
  storefront_id uuid references public.storefronts(id) on delete cascade,
  sent_by uuid references public.profiles(id) on delete set null,
  title text not null check (char_length(title) between 3 and 60),
  body text not null check (char_length(body) between 3 and 500),
  recipient_count integer not null default 0,
  skipped_count integer not null default 0,
  sent_at timestamptz not null default now(),
  check ((market_id is null) <> (storefront_id is null))
);
create index on public.seller_messages (market_id, sent_at desc);
create index on public.seller_messages (storefront_id, sent_at desc);
create table app.seller_message_recipients (
  message_id uuid not null references public.seller_messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  primary key (message_id, user_id)
);
create index on app.seller_message_recipients (user_id);
alter table public.seller_messages enable row level security;
create policy "owner reads own messages" on public.seller_messages for select to authenticated
  using ((select app.owns_market(market_id)) or (select app.owns_storefront(storefront_id)) or (select app.is_admin()));
grant select on public.seller_messages to authenticated;

create or replace function app.require_owner(p_type text, p_id uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_type = 'market' and (app.owns_market(p_id) or app.is_admin()) then return; end if;
  if p_type = 'storefront' and (app.owns_storefront(p_id) or app.is_admin()) then return; end if;
  raise exception 'Not allowed';
end $$;

-- shoppers this sender can reach right now
create or replace function app.reachable(p_type text, p_id uuid) returns table (user_id uuid)
language sql stable security definer set search_path = '' as $$
  select distinct o.user_id from public.optins o join public.profiles p on p.id = o.user_id
  where o.target_type = p_type and coalesce(o.market_id, o.storefront_id) = p_id and p.seller_messages
$$;

create or replace function app.message_status(p_type text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_last timestamptz;
begin
  perform app.require_owner(p_type, p_id);
  select max(sent_at) into v_last from public.seller_messages
    where (p_type = 'market' and market_id = p_id) or (p_type = 'storefront' and storefront_id = p_id);
  return jsonb_build_object(
    'reachable', (select count(*) from app.reachable(p_type, p_id)),
    'last_sent_at', v_last,
    'next_allowed_at', case when v_last is null or v_last + interval '7 days' <= now() then null else v_last + interval '7 days' end);
end $$;

-- One message per sender per 7 days. Each shopper gets at most 3 owner messages in any 7 days, across all senders.
create or replace function app.send_seller_message(p_type text, p_id uuid, p_title text, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_last timestamptz; v_name text; v_msg uuid; v_sent integer; v_total integer;
begin
  perform app.require_owner(p_type, p_id);
  p_title := trim(p_title); p_body := trim(p_body);
  if char_length(p_title) < 3 or char_length(p_title) > 60 then raise exception 'Title must be 3 to 60 characters'; end if;
  if char_length(p_body) < 3 or char_length(p_body) > 500 then raise exception 'Message must be 3 to 500 characters'; end if;
  select max(sent_at) into v_last from public.seller_messages
    where (p_type = 'market' and market_id = p_id) or (p_type = 'storefront' and storefront_id = p_id);
  if v_last is not null and v_last + interval '7 days' > now() then
    raise exception 'You can send one message a week. Your next message can go out on %', to_char((v_last + interval '7 days') at time zone 'America/Chicago', 'Mon DD at FMHH12:MI AM') || ' Central';
  end if;
  v_name := case when p_type = 'market' then (select name from public.markets where id = p_id)
                 else (select s.name || ' (booth ' || coalesce(s.booth_number, '?') || ', ' || m.name || ')'
                       from public.storefronts s join public.markets m on m.id = s.market_id where s.id = p_id) end;

  insert into public.seller_messages (sender_type, market_id, storefront_id, sent_by, title, body)
    values (p_type, case when p_type = 'market' then p_id end, case when p_type = 'storefront' then p_id end, auth.uid(), p_title, p_body)
    returning id into v_msg;

  insert into app.seller_message_recipients (message_id, user_id)
    select v_msg, r.user_id from app.reachable(p_type, p_id) r
    where (select count(*) from app.seller_message_recipients x join public.seller_messages m on m.id = x.message_id
           where x.user_id = r.user_id and m.sent_at > now() - interval '7 days') < 3;
  get diagnostics v_sent = row_count;
  select count(*) into v_total from app.reachable(p_type, p_id);

  insert into public.notifications (user_id, title, body)
    select x.user_id, v_name || ': ' || p_title,
           p_body || E'\n\nYou get this because you scanned, followed or signed up with ' || v_name || '. Turn it off in Account.'
    from app.seller_message_recipients x where x.message_id = v_msg;

  update public.seller_messages set recipient_count = v_sent, skipped_count = v_total - v_sent where id = v_msg;
  return jsonb_build_object('sent', v_sent, 'skipped', v_total - v_sent);
end $$;

-- 5. Customer list: first name and last initial, home town, activity. No email or phone.
create or replace function app.owner_customers(p_type text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_owner(p_type, p_id);
  return coalesce((select jsonb_agg(c order by c->>'last_visit' desc nulls last) from (
    select jsonb_build_object(
      'name', coalesce(nullif(trim(coalesce(p.first_name, '') || ' ' || coalesce(left(p.last_name, 1) || '.', '')), ''), 'Shopper'),
      'town', nullif(concat_ws(', ', p.home_city, p.home_state), ''),
      'scans', count(g.id),
      'first_visit', min(g.scanned_at), 'last_visit', max(g.scanned_at),
      'booths', case when p_type = 'market' then count(distinct g.storefront_id) end,
      'reachable', exists (select 1 from app.reachable(p_type, p_id) r where r.user_id = p.id)) c
    from public.profiles p
    left join public.game_scans g on g.user_id = p.id and (
      (p_type = 'storefront' and g.storefront_id = p_id) or
      (p_type = 'market' and (g.market_id = p_id or g.storefront_id in (select id from public.storefronts where market_id = p_id))))
    where p.id in (
      select g2.user_id from public.game_scans g2 where (p_type = 'storefront' and g2.storefront_id = p_id)
        or (p_type = 'market' and (g2.market_id = p_id or g2.storefront_id in (select id from public.storefronts where market_id = p_id)))
      union select o.user_id from public.optins o where o.target_type = p_type and coalesce(o.market_id, o.storefront_id) = p_id
      union select f.user_id from public.follows f where p_type = 'storefront' and f.storefront_id = p_id)
    group by p.id
    limit 2000) x(c)), '[]'::jsonb);
end $$;

-- 6. Report for a date range
create or replace function app.owner_report(p_type text, p_id uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_booths uuid[]; t0 timestamptz := p_from::timestamptz; t1 timestamptz := (p_to + 1)::timestamptz;
begin
  perform app.require_owner(p_type, p_id);
  v_booths := case when p_type = 'market' then array(select id from public.storefronts where market_id = p_id) else array[p_id] end;
  return jsonb_build_object(
    'from', p_from, 'to', p_to,
    'scans', (select count(*) from public.game_scans g where g.storefront_id = any(v_booths) and g.scanned_at >= t0 and g.scanned_at < t1),
    'customers', (select count(distinct user_id) from public.game_scans g where g.storefront_id = any(v_booths) and g.scanned_at >= t0 and g.scanned_at < t1),
    'new_customers', (select count(*) from (select user_id, min(scanned_at) f from public.game_scans where storefront_id = any(v_booths) group by user_id) x where x.f >= t0 and x.f < t1),
    'repeat_customers', (select count(*) from (select user_id from public.game_scans where storefront_id = any(v_booths) and scanned_at >= t0 and scanned_at < t1
                          group by user_id having count(distinct (scanned_at at time zone 'America/Chicago')::date) > 1) x),
    'reachable', (select count(*) from app.reachable(p_type, p_id)),
    'new_signups', (select count(*) from public.optins o where o.target_type = p_type and coalesce(o.market_id, o.storefront_id) = p_id and o.created_at >= t0 and o.created_at < t1),
    'optouts', (select count(*) from public.optouts o where o.target_type = p_type and o.target_id = p_id and o.created_at >= t0 and o.created_at < t1),
    'followers', (select count(*) from public.follows where storefront_id = any(v_booths)),
    'coupons_issued', (select count(*) from public.coupons where (storefront_id = any(v_booths) or (p_type = 'market' and market_id = p_id)) and issued_at >= t0 and issued_at < t1),
    'coupons_redeemed', (select count(*) from public.coupons where (storefront_id = any(v_booths) or (p_type = 'market' and market_id = p_id)) and redeemed_at >= t0 and redeemed_at < t1),
    'reviews', (select count(*) from public.reviews where (case when p_type = 'market' then market_id = p_id else storefront_id = p_id end) and updated_at >= t0 and updated_at < t1),
    'avg_stars', (select round(avg(stars)::numeric, 1) from public.reviews where (case when p_type = 'market' then market_id = p_id else storefront_id = p_id end) and not hidden),
    'daily', coalesce((select jsonb_agg(jsonb_build_object('day', d, 'scans', n, 'customers', u) order by d) from (
        select (scanned_at at time zone 'America/Chicago')::date d, count(*) n, count(distinct user_id) u from public.game_scans
        where storefront_id = any(v_booths) and scanned_at >= t0 and scanned_at < t1 group by 1) z), '[]'::jsonb),
    'by_booth', case when p_type = 'market' then coalesce((select jsonb_agg(b order by (b->>'scans')::int desc) from (
        select jsonb_build_object('name', s.name, 'booth', s.booth_number,
          'scans', (select count(*) from public.game_scans g where g.storefront_id = s.id and g.scanned_at >= t0 and g.scanned_at < t1),
          'customers', (select count(distinct user_id) from public.game_scans g where g.storefront_id = s.id and g.scanned_at >= t0 and g.scanned_at < t1),
          'followers', (select count(*) from public.follows f where f.storefront_id = s.id),
          'redeemed', (select count(*) from public.coupons c where c.storefront_id = s.id and c.redeemed_at >= t0 and c.redeemed_at < t1)) b
        from public.storefronts s where s.market_id = p_id and s.status = 'active') y), '[]'::jsonb) end,
    'ads', coalesce((select jsonb_agg(jsonb_build_object('headline', a.headline, 'plan', a.plan, 'price_cents', a.price_cents, 'paid', a.paid,
          'status', a.status, 'starts_on', a.starts_on, 'ends_on', a.ends_on,
          'views', coalesce((select sum(views) from public.ad_stats s where s.ad_id = a.id), 0),
          'clicks', coalesce((select sum(clicks) from public.ad_stats s where s.ad_id = a.id), 0),
          'route_adds', coalesce((select sum(route_adds) from public.ad_stats s where s.ad_id = a.id), 0)) order by a.starts_on desc)
        from public.ads a where a.owner_type = p_type and (case when p_type = 'market' then a.market_id else a.storefront_id end) = p_id
          and a.starts_on <= p_to and a.ends_on >= p_from), '[]'::jsonb),
    'ad_spend_cents', (select coalesce(sum(price_cents), 0) from public.ads a where a.owner_type = p_type and (case when p_type = 'market' then a.market_id else a.storefront_id end) = p_id
          and a.paid and a.starts_on <= p_to and a.ends_on >= p_from),
    'subscription', (select jsonb_build_object('plan', plan, 'status', subscription_status) from public.markets where p_type = 'market' and id = p_id
                     union all select jsonb_build_object('plan', plan, 'status', subscription_status) from public.storefronts where p_type = 'storefront' and id = p_id limit 1),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('title', title, 'sent_at', sent_at, 'recipients', recipient_count, 'skipped', skipped_count) order by sent_at desc)
        from public.seller_messages m where ((p_type = 'market' and m.market_id = p_id) or (p_type = 'storefront' and m.storefront_id = p_id))
          and m.sent_at >= t0 and m.sent_at < t1), '[]'::jsonb));
end $$;

-- 7. Grants and public wrappers
revoke all on function app.optin_removed(), app.optin_added(), app.scan_optin(), app.require_owner(text, uuid), app.reachable(text, uuid),
  app.message_status(text, uuid), app.send_seller_message(text, uuid, text, text), app.owner_customers(text, uuid),
  app.owner_report(text, uuid, date, date) from public, anon, authenticated;
grant execute on function app.require_owner(text, uuid), app.reachable(text, uuid), app.message_status(text, uuid),
  app.send_seller_message(text, uuid, text, text), app.owner_customers(text, uuid), app.owner_report(text, uuid, date, date) to authenticated;

create function public.message_status(p_type text, p_id uuid) returns jsonb language sql security invoker set search_path = '' as $$ select app.message_status(p_type, p_id) $$;
create function public.send_seller_message(p_type text, p_id uuid, p_title text, p_body text) returns jsonb language sql security invoker set search_path = '' as $$ select app.send_seller_message(p_type, p_id, p_title, p_body) $$;
create function public.owner_customers(p_type text, p_id uuid) returns jsonb language sql security invoker set search_path = '' as $$ select app.owner_customers(p_type, p_id) $$;
create function public.owner_report(p_type text, p_id uuid, p_from date, p_to date) returns jsonb language sql security invoker set search_path = '' as $$ select app.owner_report(p_type, p_id, p_from, p_to) $$;
revoke execute on function public.message_status(text, uuid), public.send_seller_message(text, uuid, text, text),
  public.owner_customers(text, uuid), public.owner_report(text, uuid, date, date) from public, anon, authenticated;
grant execute on function public.message_status(text, uuid), public.send_seller_message(text, uuid, text, text),
  public.owner_customers(text, uuid), public.owner_report(text, uuid, date, date) to authenticated;
