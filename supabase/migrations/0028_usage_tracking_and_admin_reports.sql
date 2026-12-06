-- Usage tracking (page views and funnel steps, tagged with the flyer or QR code that brought the visitor)
-- and the first admin reports: growth, sources, engagement, games and prizes, money and account health.

create table public.app_events (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  anon_id text not null check (char_length(anon_id) between 8 and 40),
  user_id uuid references public.profiles(id) on delete set null,
  event text not null check (event in ('page_view','signup_started','signup_done','join_page','route_planned','directions_opened','game_page')),
  path text check (char_length(path) <= 200),
  src text check (char_length(src) <= 60)
);
create index app_events_at on public.app_events (occurred_at);
create index app_events_anon on public.app_events (anon_id, occurred_at);
alter table public.app_events enable row level security;
-- No select/insert policies: rows are written only through app.track and read only through admin reports.
revoke all on public.app_events from anon, authenticated;

alter table public.profiles add column if not exists signup_source text check (char_length(signup_source) <= 60);

create or replace function app.track(p_event text, p_anon text, p_path text, p_src text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_anon is null or char_length(p_anon) not between 8 and 40 then return; end if;
  -- Simple flood guard: at most 300 events per browser per hour.
  if (select count(*) from public.app_events where anon_id = p_anon and occurred_at > now() - interval '1 hour') >= 300 then return; end if;
  insert into public.app_events (anon_id, user_id, event, path, src)
    values (p_anon, auth.uid(), p_event, left(p_path, 200), nullif(left(regexp_replace(coalesce(p_src, ''), '[^a-z0-9_-]', '', 'gi'), 60), ''));
exception when check_violation then return;
end $$;

-- Saves where a new account came from (first flyer or QR tag seen), once, right after sign-up.
create or replace function app.set_signup_source(p_src text) returns void
language sql security definer set search_path = '' as $$
  update public.profiles set signup_source = nullif(left(regexp_replace(coalesce(p_src, ''), '[^a-z0-9_-]', '', 'gi'), 60), '')
  where id = auth.uid() and signup_source is null and created_at > now() - interval '1 day'
$$;

create or replace function app.admin_reports(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_from timestamptz; v_to timestamptz;
begin
  perform app.require_admin();
  v_from := (p_from::timestamp at time zone 'America/Chicago');
  v_to := ((p_to + 1)::timestamp at time zone 'America/Chicago');
  return jsonb_build_object(
    'growth', jsonb_build_object(
      'visitors', (select count(distinct anon_id) from public.app_events where occurred_at >= v_from and occurred_at < v_to),
      'page_views', (select count(*) from public.app_events where event = 'page_view' and occurred_at >= v_from and occurred_at < v_to),
      'signups_started', (select count(distinct anon_id) from public.app_events where event = 'signup_started' and occurred_at >= v_from and occurred_at < v_to),
      'new_accounts', (select count(*) from public.profiles where created_at >= v_from and created_at < v_to),
      'total_accounts', (select count(*) from public.profiles),
      'markets_approved', (select count(*) from public.markets where status = 'approved' and owner_id is not null),
      'markets_pending', (select count(*) from public.markets where status = 'pending'),
      'markets_unclaimed', (select count(*) from public.markets where status = 'unclaimed' or owner_id is null),
      'new_markets', (select count(*) from public.markets where owner_id is not null and created_at >= v_from and created_at < v_to),
      'active_booths', (select count(*) from public.storefronts where status = 'active'),
      'new_booths', (select count(*) from public.storefronts where created_at >= v_from and created_at < v_to),
      'paying_booths', (select count(*) from public.storefronts where status = 'active' and subscription_status = 'active'),
      -- vendor sign-up rate: Storefronts on Treasure Route vs the vendor counts approved Markets report on their profiles
      'reported_vendors', (select coalesce(sum(vendor_count), 0) from public.markets where status = 'approved' and owner_id is not null),
      'booths_at_reporting_markets', (select count(*) from public.storefronts s join public.markets m on m.id = s.market_id
        where s.status = 'active' and m.status = 'approved' and m.owner_id is not null and m.vendor_count > 0),
      'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', d::date, 'visitors', coalesce(v.n, 0), 'accounts', coalesce(a.n, 0)) order by d), '[]'::jsonb)
        from generate_series(p_from, p_to, interval '1 day') d
        left join (select (occurred_at at time zone 'America/Chicago')::date as dy, count(distinct anon_id) n from public.app_events
                   where occurred_at >= v_from and occurred_at < v_to group by 1) v on v.dy = d::date
        left join (select (created_at at time zone 'America/Chicago')::date as dy, count(*) n from public.profiles
                   where created_at >= v_from and created_at < v_to group by 1) a on a.dy = d::date),
      'sources', (select coalesce(jsonb_agg(s order by (s->>'visitors')::int desc), '[]'::jsonb) from (
        select jsonb_build_object('src', coalesce(e.src, '(direct)'), 'visitors', count(distinct e.anon_id),
          'accounts', (select count(*) from public.profiles p where coalesce(p.signup_source, '(direct)') = coalesce(e.src, '(direct)')
                       and p.created_at >= v_from and p.created_at < v_to)) s
        from public.app_events e where e.occurred_at >= v_from and e.occurred_at < v_to group by e.src) x),
      'top_pages', (select coalesce(jsonb_agg(t order by (t->>'views')::int desc), '[]'::jsonb) from (
        select jsonb_build_object('path', regexp_replace(path, '/[0-9a-f-]{36}', '/:id', 'g'), 'views', count(*)) t
        from public.app_events where event = 'page_view' and occurred_at >= v_from and occurred_at < v_to
        group by regexp_replace(path, '/[0-9a-f-]{36}', '/:id', 'g') order by count(*) desc limit 10) x)
    ),
    'engagement', jsonb_build_object(
      'scans', (select count(*) from public.game_scans where scanned_at >= v_from and scanned_at < v_to),
      'scanners', (select count(distinct user_id) from public.game_scans where scanned_at >= v_from and scanned_at < v_to),
      'repeat_scanners', (select count(*) from (select user_id from public.game_scans where scanned_at >= v_from and scanned_at < v_to
                          group by user_id having count(distinct (scanned_at at time zone 'America/Chicago')::date) > 1) r),
      'ratings', (select count(*) from public.reviews where updated_at >= v_from and updated_at < v_to),
      'follows', (select count(*) from public.follows where created_at >= v_from and created_at < v_to),
      'routes_saved', (select count(*) from public.saved_routes where created_at >= v_from and created_at < v_to),
      'directions_opened', (select count(*) from public.app_events where event = 'directions_opened' and occurred_at >= v_from and occurred_at < v_to),
      'seller_messages', (select count(*) from public.seller_messages where sent_at >= v_from and sent_at < v_to),
      'message_recipients', (select coalesce(sum(recipient_count), 0) from public.seller_messages where sent_at >= v_from and sent_at < v_to)
    ),
    'games', jsonb_build_object(
      'games_held', (select count(*) from public.games where window_start >= v_from and window_start < v_to and status in ('live','paused','completed')),
      'games_scheduled', (select count(*) from public.games where status = 'scheduled' and window_start >= now()),
      'games_needing_prize', (select count(*) from public.games where status = 'scheduled' and prize_gift_id is null),
      'bingo_players', (select count(*) from public.bingo_cards where created_at >= v_from and created_at < v_to),
      'bingo_finishers', (select count(*) from public.bingo_cards where completed_at >= v_from and completed_at < v_to),
      'prizes_awarded', (select count(*) from public.coupons where kind = 'prize' and issued_at >= v_from and issued_at < v_to),
      'prizes_redeemed', (select count(*) from public.coupons where kind = 'prize' and redeemed_at >= v_from and redeemed_at < v_to),
      'coupons_issued', (select count(*) from public.coupons where kind <> 'prize' and issued_at >= v_from and issued_at < v_to),
      'coupons_redeemed', (select count(*) from public.coupons where kind <> 'prize' and redeemed_at >= v_from and redeemed_at < v_to),
      'prize_bank_available', (select count(*) from public.prize_bank where status = 'available')
    ),
    'money', jsonb_build_object(
      'subscriptions', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select jsonb_build_object('type', t, 'status', subscription_status, 'plan', coalesce(plan, '—'), 'count', count(*)) x
        from (select 'market' t, subscription_status, plan from public.markets where owner_id is not null
              union all select case when founding then 'storefront (founding)' else 'storefront' end, subscription_status, plan
              from public.storefronts where status = 'active') a
        group by t, subscription_status, plan order by t, subscription_status) y),
      'invoices_paid_cents', (select coalesce(sum(total_cents), 0) from public.invoices where status = 'paid' and paid_at >= v_from and paid_at < v_to),
      'invoices_open_cents', (select coalesce(sum(total_cents), 0) from public.invoices where status = 'open'),
      'ads_paid_cents', (select coalesce(sum(price_cents), 0) from public.ads where paid and created_at >= v_from and created_at < v_to),
      'ads_running', (select count(*) from public.ads where status = 'approved' and current_date between starts_on and ends_on)
    ),
    'health', jsonb_build_object(
      'past_due', (select count(*) from public.markets where subscription_status = 'past_due') + (select count(*) from public.storefronts where subscription_status = 'past_due' and status = 'active'),
      'lapsed_in_range', (select count(*) from public.markets where lapsed_at >= v_from and lapsed_at < v_to) + (select count(*) from public.storefronts where lapsed_at >= v_from and lapsed_at < v_to),
      'setup_fee_due', (select count(*) from public.markets where setup_fee_due and owner_id is not null) + (select count(*) from public.storefronts where setup_fee_due and status = 'active'),
      'open_tickets', (select count(*) from public.tickets where status <> 'closed')
    )
  );
end $$;

revoke execute on function app.track(text, text, text, text), app.set_signup_source(text), app.admin_reports(date, date) from public;
grant execute on function app.track(text, text, text, text) to anon, authenticated;
grant execute on function app.set_signup_source(text), app.admin_reports(date, date) to authenticated;
revoke execute on function app.set_signup_source(text), app.admin_reports(date, date) from anon;

create function public.track(p_event text, p_anon text, p_path text default null, p_src text default null) returns void
  language sql security invoker set search_path = '' as $$ select app.track(p_event, p_anon, p_path, p_src) $$;
create function public.set_signup_source(p_src text) returns void
  language sql security invoker set search_path = '' as $$ select app.set_signup_source(p_src) $$;
create function public.admin_reports(p_from date, p_to date) returns jsonb
  language sql security invoker set search_path = '' as $$ select app.admin_reports(p_from, p_to) $$;
revoke execute on function public.track(text, text, text, text), public.set_signup_source(text), public.admin_reports(date, date) from public, anon, authenticated;
grant execute on function public.track(text, text, text, text) to anon, authenticated;
grant execute on function public.set_signup_source(text), public.admin_reports(date, date) to authenticated;
