-- 30 days = 25% off the weekly rate, 90 days = 40% off, rounded.
create or replace function app.ad_price_cents(p_type text, p_plan text) returns integer
language sql immutable set search_path = '' as $$
  select case p_type
    when 'storefront' then case p_plan when 'week' then 1000 when 'month' then 3200 when 'season' then 7500 end
    when 'stop'       then case p_plan when 'week' then 1500 when 'month' then 4800 when 'season' then 11500 end
    when 'market'     then case p_plan when 'week' then 2500 when 'month' then 8000 when 'season' then 19000 end
  end
$$;
