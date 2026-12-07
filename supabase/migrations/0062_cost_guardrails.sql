-- Cost guardrails: caps that stop runaway growth, a weekly clean-up of old non-financial data,
-- and a usage snapshot with an admin alert before we reach the Supabase Pro allowances (8 GB database, 100 GB files).
-- Sales, items, ledgers and settlements are business records and are never pruned.

create table if not exists app.cost_limits (key text primary key, value bigint not null, note text);
insert into app.cost_limits (key, value, note) values
  ('vendor_floor_items', 5000, 'Items on the floor or on hold for one vendor'),
  ('market_floor_items', 100000, 'Items on the floor or on hold for one Market'),
  ('ad_images_per_user', 40, 'Featured-ad photos one person can keep'),
  ('alert_db_bytes', 6442450944, 'Alert admins at 6 GB of the 8 GB database allowance'),
  ('alert_files_bytes', 85899345920, 'Alert admins at 80 GB of the 100 GB file allowance'),
  ('keep_events_months', 25, 'Shopper activity events'),
  ('keep_game_scans_months', 25, 'Game scans'),
  ('keep_read_notices_months', 6, 'Read inbox notices')
on conflict (key) do nothing;
revoke all on app.cost_limits from public, anon, authenticated;

create or replace function app.cost_limit(p_key text) returns bigint language sql stable security definer set search_path = '' as $$
  select value from app.cost_limits where key = p_key $$;

-- 1. Inventory caps (a typo or bad import cannot load millions of rows).
create index if not exists vm_items_vendor_status_idx on public.vm_items (vendor_id, status);
create index if not exists vm_items_market_status_idx on public.vm_items (market_id, status);
create or replace function app.items_cap() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status not in ('available', 'on_hold') then return new; end if;
  if tg_op = 'UPDATE' and old.status in ('available', 'on_hold') and old.vendor_id = new.vendor_id then return new; end if;
  if (select count(*) from public.vm_items where vendor_id = new.vendor_id and status in ('available', 'on_hold')) >= app.cost_limit('vendor_floor_items') then
    raise exception 'This vendor already has % items on the floor. Mark sold or removed items first, or ask Treasure Route to raise the limit.', app.cost_limit('vendor_floor_items');
  end if;
  if (select count(*) from public.vm_items where market_id = new.market_id and status in ('available', 'on_hold')) >= app.cost_limit('market_floor_items') then
    raise exception 'This Market already has % items on the floor. Ask Treasure Route to raise the limit.', app.cost_limit('market_floor_items');
  end if;
  return new;
end $$;
create or replace trigger items_cap before insert or update of status, vendor_id on public.vm_items for each row execute function app.items_cap();

-- 2. Photo limits: featured-ad photos at most 1 MB each (the app shrinks them to ~150 KB), and a per-person count.
update storage.buckets set file_size_limit = 1048576 where id = 'ad-images';
create or replace function app.ad_images_room() returns boolean language sql stable security definer set search_path = '' as $$
  select (select count(*) from storage.objects where bucket_id = 'ad-images' and owner = auth.uid()) < app.cost_limit('ad_images_per_user') $$;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'ad image quota') then
    create policy "ad image quota" on storage.objects as restrictive for insert to authenticated
      with check (bucket_id <> 'ad-images' or (select app.ad_images_room()));
  end if;
end $$;

-- 3. Usage snapshot for admins.
create table if not exists app.usage_history (taken_at timestamptz primary key default now(), db_bytes bigint, file_bytes bigint, details jsonb);
revoke all on app.usage_history from public, anon, authenticated;
create or replace function app.usage_now() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'db_bytes', pg_database_size(current_database()),
    'file_bytes', (select coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects),
    'buckets', (select coalesce(jsonb_object_agg(b, s), '{}') from (select bucket_id b, sum((metadata->>'size')::bigint) s from storage.objects group by 1) x),
    'tables', (select jsonb_agg(jsonb_build_object('table', relname, 'bytes', pg_total_relation_size(relid), 'rows', n_live_tup) order by pg_total_relation_size(relid) desc)
               from (select * from pg_stat_user_tables where schemaname = 'public' order by pg_total_relation_size(relid) desc limit 12) t),
    'alert_db_bytes', app.cost_limit('alert_db_bytes'), 'alert_files_bytes', app.cost_limit('alert_files_bytes'),
    'db_allowance_bytes', 8589934592, 'files_allowance_bytes', 107374182400)
$$;
create or replace function app.usage_report() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_admin() then raise exception 'Admins only'; end if;
  return app.usage_now() || jsonb_build_object('history', (select coalesce(jsonb_agg(jsonb_build_object('taken_at', taken_at, 'db_bytes', db_bytes, 'file_bytes', file_bytes) order by taken_at), '[]')
    from (select * from app.usage_history order by taken_at desc limit 26) h));
end $$;
create or replace function public.usage_report() returns jsonb language sql stable set search_path = '' as $$ select app.usage_report() $$;

-- 4. Weekly clean-up and alert.
create or replace function app.weekly_upkeep() returns jsonb language plpgsql security definer set search_path = '' as $$
declare u jsonb; e int; g int; n int;
begin
  delete from public.app_events where occurred_at < now() - make_interval(months => app.cost_limit('keep_events_months')::int); get diagnostics e = row_count;
  delete from public.game_scans where scanned_at < now() - make_interval(months => app.cost_limit('keep_game_scans_months')::int); get diagnostics g = row_count;
  delete from public.notifications where read_at is not null and read_at < now() - make_interval(months => app.cost_limit('keep_read_notices_months')::int); get diagnostics n = row_count;
  u := app.usage_now();
  insert into app.usage_history (db_bytes, file_bytes, details) values ((u->>'db_bytes')::bigint, (u->>'file_bytes')::bigint, jsonb_build_object('pruned_events', e, 'pruned_scans', g, 'pruned_notices', n));
  delete from app.usage_history where taken_at < now() - interval '2 years';
  if (u->>'db_bytes')::bigint >= app.cost_limit('alert_db_bytes') or (u->>'file_bytes')::bigint >= app.cost_limit('alert_files_bytes') then
    insert into public.notifications (user_id, title, body)
    select p.id, 'Storage is nearing the Supabase allowance',
      format('Database %s of 8 GB, files %s of 100 GB. Open Company admin → Usage & costs to see what is growing.',
        pg_size_pretty((u->>'db_bytes')::bigint), pg_size_pretty((u->>'file_bytes')::bigint))
    from public.profiles p where p.is_admin;
  end if;
  return u;
end $$;
select cron.unschedule('weekly-upkeep') where exists (select 1 from cron.job where jobname = 'weekly-upkeep');
select cron.schedule('weekly-upkeep', '17 8 * * 1', $$select app.weekly_upkeep()$$);

revoke execute on function app.cost_limit(text), app.items_cap(), app.ad_images_room(), app.usage_now(), app.usage_report(), app.weekly_upkeep() from public, anon;
grant execute on function app.ad_images_room(), app.usage_report() to authenticated;
revoke execute on function public.usage_report() from public, anon;
grant execute on function public.usage_report() to authenticated;
