-- 7, 30 and 90 days; each longer tier is 25% off the daily rate of the tier below. New Markets get their first 7-day ad free.
-- (Applied to the project; see the Supabase migration history for the full function bodies of app.request_ad and the free-week trigger.)
create or replace function app.ad_price_cents(p_type text, p_plan text) returns integer
language sql immutable set search_path = '' as $$
  select case p_type
    when 'storefront' then case p_plan when 'week' then 1000 when 'month' then 3200 when 'season' then 7200 end
    when 'stop'       then case p_plan when 'week' then 1500 when 'month' then 4800 when 'season' then 10800 end
    when 'market'     then case p_plan when 'week' then 2500 when 'month' then 8000 when 'season' then 18100 end
  end
$$;
alter table public.markets add column free_ad_used boolean not null default false;
