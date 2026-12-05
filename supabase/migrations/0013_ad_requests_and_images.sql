-- Ad thumbnails in Storage, and self-serve ad requests from Market and Storefront owners (admins still approve).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('ad-images', 'ad-images', true, 2097152, array['image/jpeg','image/png','image/webp'])
  on conflict (id) do nothing;
-- Signed-in users upload only into a folder named with their own user id; admins can upload anywhere in the bucket.
create policy "upload own ad images" on storage.objects for insert to authenticated
  with check (bucket_id = 'ad-images' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select app.is_admin())));
create policy "replace own ad images" on storage.objects for update to authenticated
  using (bucket_id = 'ad-images' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select app.is_admin())));

create or replace function app.ad_price_cents(p_type text, p_plan text) returns integer
language sql immutable set search_path = '' as $$
  select case p_type
    when 'storefront' then case p_plan when 'week' then 1000 when 'month' then 3000 when 'season' then 7500 end
    when 'stop'       then case p_plan when 'week' then 1500 when 'month' then 4500 when 'season' then 11000 end
    when 'market'     then case p_plan when 'week' then 2500 when 'month' then 7500 when 'season' then 18000 end
  end
$$;

-- An owner asks for a featured ad. It is saved as pending and unpaid at the standard price; admins approve it.
create or replace function app.request_ad(p_type text, p_owner_id uuid, p_headline text, p_body text, p_image_url text,
  p_plan text, p_radius integer, p_start date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_lat double precision; v_lng double precision; v_market uuid; v_link text;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  if p_plan not in ('week','month','season') then raise exception 'Choose 1 week, 1 month or a season'; end if;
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
  insert into public.ads (owner_type, market_id, storefront_id, headline, body, image_url, link, area_lat, area_lng, radius_mi,
      starts_on, ends_on, plan, price_cents, paid, status, created_by)
    values (p_type, v_market, case when p_type = 'storefront' then p_owner_id end, left(p_headline, 60), left(p_body, 140), p_image_url, v_link,
      v_lat, v_lng, coalesce(p_radius, 50), p_start,
      p_start + (case p_plan when 'week' then 7 when 'month' then 30 else 90 end) - 1,
      p_plan, app.ad_price_cents(p_type, p_plan), false, 'pending', auth.uid())
    returning id into v_id;
  insert into public.notifications (user_id, title, body)
    select id, 'New featured ad request', left(p_headline, 60) from public.profiles where is_admin;
  return v_id;
end $$;

-- An owner's own ads with their results.
create or replace function app.my_ads() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'headline', a.headline, 'image_url', a.image_url, 'plan', a.plan,
      'price_cents', a.price_cents, 'paid', a.paid, 'status', a.status, 'review_note', a.review_note, 'starts_on', a.starts_on, 'ends_on', a.ends_on,
      'views', coalesce((select sum(views) from public.ad_stats where ad_id = a.id), 0),
      'clicks', coalesce((select sum(clicks) from public.ad_stats where ad_id = a.id), 0),
      'route_adds', coalesce((select sum(route_adds) from public.ad_stats where ad_id = a.id), 0)) order by a.created_at desc)
    from public.ads a
    where (a.owner_type = 'market' and app.owns_market(a.market_id)) or (a.owner_type = 'storefront' and app.owns_storefront(a.storefront_id))), '[]'::jsonb);
end $$;

revoke all on function app.ad_price_cents(text, text), app.request_ad(text, uuid, text, text, text, text, integer, date), app.my_ads() from public, anon, authenticated;
grant execute on function app.request_ad(text, uuid, text, text, text, text, integer, date), app.my_ads() to authenticated;
create function public.request_ad(p_type text, p_owner_id uuid, p_headline text, p_body text, p_image_url text, p_plan text, p_radius integer, p_start date) returns uuid
  language sql security invoker set search_path = '' as $$ select app.request_ad(p_type, p_owner_id, p_headline, p_body, p_image_url, p_plan, p_radius, p_start) $$;
create function public.my_ads() returns jsonb language sql security invoker set search_path = '' as $$ select app.my_ads() $$;
revoke execute on function public.request_ad(text, uuid, text, text, text, text, integer, date), public.my_ads() from public, anon, authenticated;
grant execute on function public.request_ad(text, uuid, text, text, text, text, integer, date), public.my_ads() to authenticated;
