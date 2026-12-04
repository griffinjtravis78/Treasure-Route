-- ================================================================ helpers
create or replace function app.owns_market(p_market_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.markets m where m.id = p_market_id and m.owner_id = auth.uid())
$$;

create or replace function app.owns_storefront(p_storefront_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.storefronts s where s.id = p_storefront_id and s.owner_id = auth.uid())
$$;

create or replace function app.owns_market_of_storefront(p_storefront_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.storefronts s join public.markets m on m.id = s.market_id
                 where s.id = p_storefront_id and m.owner_id = auth.uid())
$$;

create or replace function app.market_allows_sales(p_storefront_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select m.allow_vendor_sales from public.storefronts s join public.markets m on m.id = s.market_id
                   where s.id = p_storefront_id), false)
$$;

create or replace function app.km(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns double precision language sql immutable set search_path = '' as $$
  select 6371 * 2 * asin(sqrt(power(sin(radians(lat2 - lat1) / 2), 2)
         + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)))
$$;

create or replace function app.log(p_action text, p_reason text, p_details jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into public.admin_log (admin_id, action, reason, details) values (auth.uid(), p_action, p_reason, p_details)
$$;

create or replace function app.require_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_admin() then raise exception 'Admins only'; end if;
end $$;

-- ================================================================ RLS
alter table public.profiles enable row level security;
alter table public.markets enable row level security;
alter table public.market_hours enable row level security;
alter table public.categories enable row level security;
alter table public.storefronts enable row level security;
alter table public.storefront_private enable row level security;
alter table public.storefront_categories enable row level security;
alter table public.products enable row level security;
alter table public.permission_codes enable row level security;
alter table public.offers enable row level security;
alter table public.reviews enable row level security;
alter table public.follows enable row level security;
alter table public.optins enable row level security;
alter table public.stops enable row level security;
alter table public.coupons enable row level security;
alter table public.games enable row level security;
alter table public.game_hints enable row level security;
alter table public.game_scans enable row level security;
alter table public.admin_log enable row level security;
alter table public.messages enable row level security;
alter table public.notifications enable row level security;
alter table public.saved_routes enable row level security;
alter table public.market_waitlist enable row level security;

-- profiles
create policy "own profile or admin" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select app.is_admin()));
create policy "update own profile" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- markets
create policy "public sees approved and unclaimed markets" on public.markets for select to anon, authenticated
  using (status in ('approved','unclaimed') or owner_id = (select auth.uid()) or (select app.is_admin()));
create policy "owners register a market" on public.markets for insert to authenticated
  with check (owner_id = (select auth.uid()) and status = 'pending');
create policy "owners edit their market" on public.markets for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- market hours
create policy "anyone reads hours" on public.market_hours for select to anon, authenticated using (true);
create policy "owner writes hours" on public.market_hours for insert to authenticated
  with check ((select app.owns_market(market_id)));
create policy "owner updates hours" on public.market_hours for update to authenticated
  using ((select app.owns_market(market_id))) with check ((select app.owns_market(market_id)));
create policy "owner deletes hours" on public.market_hours for delete to authenticated
  using ((select app.owns_market(market_id)));

-- categories
create policy "anyone reads categories" on public.categories for select to anon, authenticated using (true);

-- storefronts
create policy "public sees active storefronts" on public.storefronts for select to anon, authenticated
  using (status = 'active' or owner_id = (select auth.uid())
         or (select app.owns_market_of_storefront(id)) or (select app.is_admin()));
create policy "owner edits storefront" on public.storefronts for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- storefront private info: owner, that Market's owner, admins
create policy "private info readers" on public.storefront_private for select to authenticated
  using ((select app.owns_storefront(storefront_id)) or (select app.owns_market_of_storefront(storefront_id))
         or (select app.is_admin()));
create policy "owner updates private info" on public.storefront_private for update to authenticated
  using ((select app.owns_storefront(storefront_id))) with check ((select app.owns_storefront(storefront_id)));

-- storefront categories
create policy "anyone reads storefront categories" on public.storefront_categories for select to anon, authenticated using (true);
create policy "owner adds categories" on public.storefront_categories for insert to authenticated
  with check ((select app.owns_storefront(storefront_id)));
create policy "owner removes categories" on public.storefront_categories for delete to authenticated
  using ((select app.owns_storefront(storefront_id)));

-- products
create policy "anyone reads products" on public.products for select to anon, authenticated using (true);
create policy "owner adds products" on public.products for insert to authenticated
  with check ((select app.owns_storefront(storefront_id)));
create policy "owner edits products" on public.products for update to authenticated
  using ((select app.owns_storefront(storefront_id))) with check ((select app.owns_storefront(storefront_id)));
create policy "owner deletes products" on public.products for delete to authenticated
  using ((select app.owns_storefront(storefront_id)));

-- permission codes: market owner reads their own codes (created through a function)
create policy "market owner reads codes" on public.permission_codes for select to authenticated
  using ((select app.owns_market(market_id)) or (select app.is_admin()));

-- offers: only when the Market allows vendor sales
create policy "anyone reads active offers" on public.offers for select to anon, authenticated
  using (active or (select app.owns_storefront(storefront_id)));
create policy "owner adds offers when allowed" on public.offers for insert to authenticated
  with check ((select app.owns_storefront(storefront_id)) and (select app.market_allows_sales(storefront_id)));
create policy "owner edits offers" on public.offers for update to authenticated
  using ((select app.owns_storefront(storefront_id)))
  with check ((select app.owns_storefront(storefront_id)) and (select app.market_allows_sales(storefront_id)));
create policy "owner deletes offers" on public.offers for delete to authenticated
  using ((select app.owns_storefront(storefront_id)));

-- reviews (written through leave_review)
create policy "anyone reads visible reviews" on public.reviews for select to anon, authenticated
  using (not hidden or user_id = (select auth.uid()) or (select app.is_admin()));

-- follows and opt-ins: your own
create policy "own follows" on public.follows for select to authenticated using (user_id = (select auth.uid()));
create policy "add own follow" on public.follows for insert to authenticated with check (user_id = (select auth.uid()));
create policy "remove own follow" on public.follows for delete to authenticated using (user_id = (select auth.uid()));
create policy "own optins" on public.optins for select to authenticated using (user_id = (select auth.uid()));
create policy "remove own optin" on public.optins for delete to authenticated using (user_id = (select auth.uid()));

-- stops
create policy "anyone reads active stops" on public.stops for select to anon, authenticated
  using (active or (select app.is_admin()));
create policy "admin adds stops" on public.stops for insert to authenticated with check ((select app.is_admin()));
create policy "admin edits stops" on public.stops for update to authenticated
  using ((select app.is_admin())) with check ((select app.is_admin()));

-- coupons: your own wallet
create policy "own coupons" on public.coupons for select to authenticated
  using (user_id = (select auth.uid()) or (select app.is_admin()));

-- games: public facts only (the answer is in app.game_secrets)
create policy "anyone reads games" on public.games for select to anon, authenticated using (true);
create policy "released hints" on public.game_hints for select to anon, authenticated
  using (release_at <= now() or (select app.is_admin()));
create policy "admin adds hints" on public.game_hints for insert to authenticated with check ((select app.is_admin()));
create policy "admin deletes hints" on public.game_hints for delete to authenticated using ((select app.is_admin()));
create policy "own scans" on public.game_scans for select to authenticated
  using (user_id = (select auth.uid()) or (select app.is_admin()));

-- admin tables
create policy "admin reads log" on public.admin_log for select to authenticated using ((select app.is_admin()));
create policy "admin reads messages" on public.messages for select to authenticated using ((select app.is_admin()));
create policy "admin reads waitlist" on public.market_waitlist for select to authenticated using ((select app.is_admin()));
create policy "anyone joins waitlist" on public.market_waitlist for insert to anon, authenticated with check (true);

-- notifications and saved routes: your own
create policy "own notifications" on public.notifications for select to authenticated using (user_id = (select auth.uid()));
create policy "mark own notifications read" on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own routes" on public.saved_routes for select to authenticated using (user_id = (select auth.uid()));
create policy "save own routes" on public.saved_routes for insert to authenticated with check (user_id = (select auth.uid()));
create policy "delete own routes" on public.saved_routes for delete to authenticated using (user_id = (select auth.uid()));

-- ================================================================ grants (Data API access is opt-in)
grant usage on schema public to anon, authenticated;
grant select on public.markets, public.market_hours, public.categories, public.storefronts,
  public.storefront_categories, public.products, public.offers, public.reviews, public.stops,
  public.games, public.game_hints to anon, authenticated;
grant insert on public.market_waitlist to anon, authenticated;

grant select on public.profiles, public.storefront_private, public.permission_codes, public.follows,
  public.optins, public.coupons, public.game_scans, public.admin_log, public.messages,
  public.notifications, public.saved_routes, public.market_waitlist to authenticated;
grant update (first_name, last_name, home_city, home_state, home_zip, age_confirmed) on public.profiles to authenticated;
grant insert on public.markets to authenticated;
grant update (name, street, city, state, zip, website, email, phone, lat, lng, sq_ft, vendor_count, photo_url, allow_vendor_sales)
  on public.markets to authenticated;
grant insert, update, delete on public.market_hours to authenticated;
grant update (name, booth_number, description) on public.storefronts to authenticated;
grant update (first_name, last_name, email, phone, sales_tax_number, ein) on public.storefront_private to authenticated;
grant insert, delete on public.storefront_categories to authenticated;
grant insert, update, delete on public.products, public.offers to authenticated;
grant insert, delete on public.follows, public.saved_routes to authenticated;
grant delete on public.optins to authenticated;
grant insert, update on public.stops to authenticated;
grant insert, delete on public.game_hints to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant usage on sequence public.categories_id_seq to authenticated;

-- ================================================================ privileged functions (app schema)
create or replace function app.create_permission_code(p_market_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_code text;
begin
  if not app.owns_market(p_market_id) then raise exception 'Only this Market''s owner can create codes'; end if;
  v_code := upper(substr(md5(gen_random_uuid()::text), 1, 4) || '-' || substr(md5(gen_random_uuid()::text), 1, 4));
  insert into public.permission_codes (code, market_id) values (v_code, p_market_id);
  return v_code;
end $$;

create or replace function app.join_market(p_code text, p_name text, p_booth text, p_first text, p_last text,
  p_email text, p_phone text, p_tax text, p_ein text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_pc public.permission_codes; v_id uuid;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  select * into v_pc from public.permission_codes where code = upper(trim(p_code)) for update;
  if not found then raise exception 'That permission code was not found'; end if;
  if v_pc.used_at is not null then raise exception 'That permission code was already used'; end if;
  if v_pc.expires_at < now() then raise exception 'That permission code has expired'; end if;
  if exists (select 1 from public.storefronts where owner_id = auth.uid() and market_id = v_pc.market_id and status = 'active') then
    raise exception 'You already have a Storefront in this Market';
  end if;
  insert into public.storefronts (market_id, owner_id, name, booth_number)
    values (v_pc.market_id, auth.uid(), p_name, p_booth) returning id into v_id;
  insert into public.storefront_private (storefront_id, first_name, last_name, email, phone, sales_tax_number, ein)
    values (v_id, p_first, p_last, p_email, p_phone, nullif(p_tax, ''), nullif(p_ein, ''));
  update public.permission_codes set used_by = auth.uid(), used_at = now() where code = v_pc.code;
  return v_id;
end $$;

create or replace function app.remove_storefront(p_storefront_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (app.owns_market_of_storefront(p_storefront_id) or app.owns_storefront(p_storefront_id) or app.is_admin()) then
    raise exception 'Not allowed';
  end if;
  update public.storefronts set status = 'removed' where id = p_storefront_id;
end $$;

create or replace function app.set_staff_pin(p_market_id uuid, p_pin text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.owns_market(p_market_id) then raise exception 'Only this Market''s owner can set the PIN'; end if;
  if p_pin !~ '^[0-9]{4,8}$' then raise exception 'PIN must be 4 to 8 digits'; end if;
  insert into app.market_secrets (market_id, staff_pin_hash)
    values (p_market_id, extensions.crypt(p_pin, extensions.gen_salt('bf')))
    on conflict (market_id) do update set staff_pin_hash = excluded.staff_pin_hash;
end $$;

create or replace function app.claim_market(p_market_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  update public.markets set owner_id = auth.uid(), status = 'pending'
    where id = p_market_id and status = 'unclaimed';
  if not found then raise exception 'This Market has already been claimed'; end if;
end $$;

-- issue a wallet coupon from an offer
create or replace function app.issue_offer_coupon(p_offer public.offers, p_kind text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_serial text; v_market uuid;
begin
  select market_id into v_market from public.storefronts where id = p_offer.storefront_id;
  v_serial := app.new_serial(case p_kind when 'sale' then 'SALE' when 'review_discount' then 'REV' else 'JOIN' end);
  insert into public.coupons (serial, user_id, kind, title, percent_off, offer_id, market_id, storefront_id, expires_at)
    values (v_serial, auth.uid(), p_kind, p_offer.title, p_offer.percent_off, p_offer.id, v_market, p_offer.storefront_id,
            coalesce(p_offer.ends_on::timestamptz + interval '1 day', now() + interval '90 days'));
  return v_serial;
end $$;

create or replace function app.leave_review(p_market_id uuid, p_storefront_id uuid, p_stars integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_offer public.offers; v_serial text; v_first boolean;
begin
  if auth.uid() is null then raise exception 'Please sign in to leave a review'; end if;
  if p_stars not between 1 and 5 then raise exception 'Stars must be 1 to 5'; end if;
  if (p_market_id is not null and app.owns_market(p_market_id))
     or (p_storefront_id is not null and (app.owns_storefront(p_storefront_id) or app.owns_market_of_storefront(p_storefront_id))) then
    raise exception 'Owners can''t rate their own Market or Storefront';
  end if;
  if p_market_id is not null then
    v_first := not exists (select 1 from public.reviews where user_id = auth.uid() and market_id = p_market_id);
    insert into public.reviews (user_id, market_id, stars) values (auth.uid(), p_market_id, p_stars)
      on conflict (user_id, market_id) where market_id is not null do update set stars = excluded.stars, updated_at = now();
  else
    v_first := not exists (select 1 from public.reviews where user_id = auth.uid() and storefront_id = p_storefront_id);
    insert into public.reviews (user_id, storefront_id, stars) values (auth.uid(), p_storefront_id, p_stars)
      on conflict (user_id, storefront_id) where storefront_id is not null do update set stars = excluded.stars, updated_at = now();
    -- review discount for leaving ANY review (never tied to the rating), once
    if v_first and app.market_allows_sales(p_storefront_id) then
      select * into v_offer from public.offers
        where storefront_id = p_storefront_id and kind = 'review_discount' and active
          and starts_on <= current_date and (ends_on is null or ends_on >= current_date)
        order by created_at desc limit 1;
      if found then v_serial := app.issue_offer_coupon(v_offer, 'review_discount'); end if;
    end if;
  end if;
  return jsonb_build_object('updated', not v_first, 'coupon_serial', v_serial);
end $$;

create or replace function app.claim_offer(p_offer_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_offer public.offers;
begin
  if auth.uid() is null then raise exception 'Please sign in to save this flyer'; end if;
  select * into v_offer from public.offers where id = p_offer_id and kind = 'sale' and active
    and starts_on <= current_date and (ends_on is null or ends_on >= current_date);
  if not found then raise exception 'This sale is not active'; end if;
  if not app.market_allows_sales(v_offer.storefront_id) then raise exception 'This Market does not allow vendor sales'; end if;
  if exists (select 1 from public.coupons where user_id = auth.uid() and offer_id = p_offer_id) then
    raise exception 'This flyer is already in your wallet';
  end if;
  return app.issue_offer_coupon(v_offer, 'sale');
end $$;

create or replace function app.opt_in(p_target_type text, p_market_id uuid, p_storefront_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_offer public.offers; v_serial text; v_rows integer; v_new boolean;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  insert into public.optins (user_id, target_type, market_id, storefront_id)
    values (auth.uid(), p_target_type, p_market_id, p_storefront_id)
    on conflict do nothing;
  get diagnostics v_rows = row_count;
  v_new := v_rows > 0;
  if v_new and p_target_type = 'storefront' and app.market_allows_sales(p_storefront_id) then
    select * into v_offer from public.offers
      where storefront_id = p_storefront_id and kind = 'signup_reward' and active
        and starts_on <= current_date and (ends_on is null or ends_on >= current_date)
      order by created_at desc limit 1;
    if found then v_serial := app.issue_offer_coupon(v_offer, 'signup_reward'); end if;
  end if;
  return jsonb_build_object('new', v_new, 'coupon_serial', v_serial);
end $$;

-- clerk side: look up and redeem (no shopper account needed, Market staff PIN required to redeem)
create or replace function app.check_coupon(p_serial text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('serial', c.serial, 'title', c.title, 'percent_off', c.percent_off, 'value_text', c.value_text,
           'status', case when c.status = 'active' and c.expires_at is not null and c.expires_at < now() then 'expired' else c.status end,
           'expires_at', c.expires_at, 'redeemed_at', c.redeemed_at,
           'market_id', c.market_id, 'market', m.name, 'storefront', s.name, 'booth', s.booth_number, 'stop', st.name)
  from public.coupons c
  left join public.markets m on m.id = c.market_id
  left join public.storefronts s on s.id = c.storefront_id
  left join public.stops st on st.id = c.stop_id
  where c.serial = upper(trim(p_serial))
$$;

create or replace function app.redeem_coupon(p_serial text, p_market_id uuid, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_c public.coupons; v_hash text;
begin
  select staff_pin_hash into v_hash from app.market_secrets where market_id = p_market_id;
  if v_hash is null or v_hash <> extensions.crypt(p_pin, v_hash) then raise exception 'Wrong staff PIN for this Market'; end if;
  select * into v_c from public.coupons where serial = upper(trim(p_serial)) for update;
  if not found then raise exception 'Coupon not found'; end if;
  if v_c.status = 'redeemed' then raise exception 'Already used on %', to_char(v_c.redeemed_at, 'Mon DD, YYYY'); end if;
  if v_c.status = 'expired' or (v_c.expires_at is not null and v_c.expires_at < now()) then raise exception 'This coupon has expired'; end if;
  if v_c.market_id is not null and v_c.market_id <> p_market_id then raise exception 'This coupon is honored at a different Market'; end if;
  update public.coupons set status = 'redeemed', redeemed_at = now() where id = v_c.id;
  return jsonb_build_object('ok', true, 'title', v_c.title, 'percent_off', v_c.percent_off);
end $$;

-- QR landing: anyone can resolve a code to its page
create or replace function app.resolve_code(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select jsonb_build_object('kind', 'market', 'market_id', id) from public.markets where qr_code = lower(trim(p_code))),
    (select jsonb_build_object('kind', 'storefront', 'storefront_id', id, 'market_id', market_id)
       from public.storefronts where qr_code = lower(trim(p_code)) and status = 'active'))
$$;

-- signed-in scan: records the visit and checks the live game
create or replace function app.scan_code(p_code text, p_lat double precision, p_lng double precision) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_target jsonb; v_game public.games; v_secret uuid; v_market public.markets; v_sf public.storefronts;
        v_profile public.profiles; v_serial text; v_result text := 'scanned';
begin
  v_target := app.resolve_code(p_code);
  if v_target is null then raise exception 'Unknown QR code'; end if;
  if auth.uid() is null then return v_target || jsonb_build_object('game', 'sign_in_to_play'); end if;

  select * into v_market from public.markets where id = (v_target->>'market_id')::uuid;
  if v_target->>'kind' = 'storefront' then
    select * into v_sf from public.storefronts where id = (v_target->>'storefront_id')::uuid;
  end if;

  select * into v_game from public.games
    where status = 'live' and game_type = 'treasure_hunt' and now() between window_start and window_end
      and winner_user_id is null
    order by window_start limit 1;

  if found and v_sf.id is not null then
    select winning_storefront_id into v_secret from app.game_secrets where game_id = v_game.id;
    select * into v_profile from public.profiles where id = auth.uid();
    if v_secret = v_sf.id then
      if v_game.require_location and (p_lat is null or app.km(p_lat, p_lng, v_market.lat, v_market.lng) > 0.8) then
        v_result := 'winner_needs_location';
      elsif not v_profile.age_confirmed then
        v_result := 'winner_needs_age';
      elsif exists (select 1 from public.games where winner_user_id = auth.uid() and winner_found_at > now() - interval '90 days') then
        v_result := 'already_won_recently';
      else
        update public.games set winner_user_id = auth.uid(), winner_storefront_id = v_sf.id, winner_found_at = now(),
               status = 'completed' where id = v_game.id;
        v_serial := app.new_serial('TH');
        insert into public.coupons (serial, user_id, kind, title, value_text, market_id, storefront_id)
          values (v_serial, auth.uid(), 'prize', coalesce(v_game.prize_title, 'Treasure Hunt prize'),
                  'Treasure Hunt winner', v_market.id, null);
        insert into public.notifications (user_id, title, body)
          select o.user_id, 'Treasure found!',
                 'A winner just scanned at ' || v_market.name || ', Booth ' || coalesce(v_sf.booth_number, '?') || '!'
          from public.optins o where o.target_type = 'company';
        insert into public.notifications (user_id, title, body)
          values (auth.uid(), 'You found the treasure!', 'Your prize is in your wallet: ' || coalesce(v_game.prize_title, 'Treasure Hunt prize'));
        v_result := 'winner';
      end if;
    else
      v_result := 'not_this_one';
    end if;
  end if;

  insert into public.game_scans (game_id, user_id, market_id, storefront_id, result)
    values (v_game.id, auth.uid(), v_market.id, v_sf.id, v_result);
  return v_target || jsonb_build_object('game', v_result, 'coupon_serial', v_serial);
end $$;

-- ---------------------------------------------------------------- owner stats
create or replace function app.market_stats(p_market_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (app.owns_market(p_market_id) or app.is_admin()) then raise exception 'Not allowed'; end if;
  return jsonb_build_object(
    'storefronts', (select count(*) from public.storefronts where market_id = p_market_id and status = 'active'),
    'reviews', (select count(*) from public.reviews where market_id = p_market_id),
    'avg_stars', (select round(avg(stars)::numeric, 1) from public.reviews where market_id = p_market_id),
    'scans', (select count(*) from public.game_scans where market_id = p_market_id),
    'signups', (select count(*) from public.optins where market_id = p_market_id),
    'coupons_issued', (select count(*) from public.coupons where market_id = p_market_id),
    'coupons_redeemed', (select count(*) from public.coupons where market_id = p_market_id and status = 'redeemed'));
end $$;

create or replace function app.storefront_stats(p_storefront_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (app.owns_storefront(p_storefront_id) or app.owns_market_of_storefront(p_storefront_id) or app.is_admin()) then
    raise exception 'Not allowed';
  end if;
  return jsonb_build_object(
    'reviews', (select count(*) from public.reviews where storefront_id = p_storefront_id),
    'avg_stars', (select round(avg(stars)::numeric, 1) from public.reviews where storefront_id = p_storefront_id),
    'scans', (select count(*) from public.game_scans where storefront_id = p_storefront_id),
    'followers', (select count(*) from public.follows where storefront_id = p_storefront_id),
    'signups', (select count(*) from public.optins where storefront_id = p_storefront_id),
    'coupons_issued', (select count(*) from public.coupons where storefront_id = p_storefront_id),
    'coupons_redeemed', (select count(*) from public.coupons where storefront_id = p_storefront_id and status = 'redeemed'));
end $$;

-- ---------------------------------------------------------------- admin: Markets
create or replace function app.admin_set_market_status(p_market_id uuid, p_status text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  update public.markets set status = p_status where id = p_market_id;
  perform app.log('market_status', p_reason, jsonb_build_object('market_id', p_market_id, 'status', p_status));
end $$;

create or replace function app.admin_hide_review(p_review_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  update public.reviews set hidden = true where id = p_review_id;
  perform app.log('hide_review', p_reason, jsonb_build_object('review_id', p_review_id));
end $$;

-- ---------------------------------------------------------------- admin: games and overrides
create or replace function app.random_open_storefront(p_date date) returns uuid
language sql security definer set search_path = '' as $$
  select s.id from public.storefronts s
  join public.markets m on m.id = s.market_id and m.status = 'approved'
  join public.market_hours h on h.market_id = m.id and h.day = extract(dow from p_date) and not h.closed
  where s.status = 'active'
  order by random() limit 1
$$;

create or replace function app.admin_create_game(p_type text, p_date date, p_start timestamptz, p_end timestamptz,
  p_prize text, p_require_location boolean, p_storefront_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_sf uuid;
begin
  perform app.require_admin();
  insert into public.games (game_type, game_date, window_start, window_end, prize_title, require_location)
    values (p_type, p_date, p_start, p_end, p_prize, coalesce(p_require_location, true)) returning id into v_id;
  if p_type = 'treasure_hunt' then
    v_sf := coalesce(p_storefront_id, app.random_open_storefront(p_date));
    if v_sf is null then raise exception 'No open Storefront found for that date'; end if;
    insert into app.game_secrets (game_id, winning_storefront_id) values (v_id, v_sf);
  end if;
  perform app.log('create_game', null, jsonb_build_object('game_id', v_id, 'type', p_type, 'date', p_date,
                  'picked', case when p_storefront_id is null then 'random' else 'manual' end));
  return v_id;
end $$;

create or replace function app.admin_game_secret(p_game_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_admin();
  return (select jsonb_build_object('storefront_id', s.id, 'storefront', s.name, 'booth', s.booth_number, 'market', m.name)
          from app.game_secrets g join public.storefronts s on s.id = g.winning_storefront_id
          join public.markets m on m.id = s.market_id where g.game_id = p_game_id);
end $$;

create or replace function app.admin_game_action(p_game_id uuid, p_action text, p_reason text,
  p_storefront_id uuid, p_minutes integer) returns void
language plpgsql security definer set search_path = '' as $$
declare v_game public.games;
begin
  perform app.require_admin();
  select * into v_game from public.games where id = p_game_id for update;
  if not found then raise exception 'Game not found'; end if;
  case p_action
    when 'go_live'  then update public.games set status = 'live' where id = p_game_id;
    when 'pause'    then update public.games set status = 'paused' where id = p_game_id;
    when 'resume'   then update public.games set status = 'live' where id = p_game_id;
    when 'cancel'   then update public.games set status = 'cancelled' where id = p_game_id;
    when 'complete' then update public.games set status = 'completed' where id = p_game_id;
    when 'extend'   then update public.games set window_end = window_end + make_interval(mins => coalesce(p_minutes, 30)) where id = p_game_id;
    when 'redraw'   then
      insert into app.game_secrets (game_id, winning_storefront_id) values (p_game_id, app.random_open_storefront(v_game.game_date))
        on conflict (game_id) do update set winning_storefront_id = excluded.winning_storefront_id;
    when 'set_storefront' then
      insert into app.game_secrets (game_id, winning_storefront_id) values (p_game_id, p_storefront_id)
        on conflict (game_id) do update set winning_storefront_id = excluded.winning_storefront_id;
    when 'void_win' then
      update public.coupons set status = 'expired'
        where user_id = v_game.winner_user_id and kind = 'prize' and issued_at >= v_game.winner_found_at - interval '1 minute';
      update public.games set winner_user_id = null, winner_storefront_id = null, winner_found_at = null, status = 'paused'
        where id = p_game_id;
      insert into app.game_secrets (game_id, winning_storefront_id) values (p_game_id, app.random_open_storefront(v_game.game_date))
        on conflict (game_id) do update set winning_storefront_id = excluded.winning_storefront_id;
    else raise exception 'Unknown action %', p_action;
  end case;
  perform app.log('game_' || p_action, p_reason, jsonb_build_object('game_id', p_game_id, 'minutes', p_minutes));
end $$;

create or replace function app.admin_release_hint_now(p_hint_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  update public.game_hints set release_at = now() where id = p_hint_id;
  perform app.log('release_hint', null, jsonb_build_object('hint_id', p_hint_id));
end $$;

-- how many Markets could a hint's categories match (hint-writer guardrail)
create or replace function app.admin_hint_match_count(p_category_ids integer[]) returns integer
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_admin();
  return (select count(distinct s.market_id) from public.storefronts s
          join public.storefront_categories sc on sc.storefront_id = s.id
          where s.status = 'active' and sc.category_id = any(p_category_ids));
end $$;

-- ---------------------------------------------------------------- admin: bulk messages
create or replace function app.admin_send_message(p_audience text, p_detail text, p_channels text[],
  p_title text, p_body text) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  perform app.require_admin();
  with recipients as (
    select distinct user_id from (
      select o.user_id from public.optins o
        where p_audience = 'all_shoppers' and o.target_type = 'company'
      union all
      select o.user_id from public.optins o join public.profiles p on p.id = o.user_id
        where p_audience = 'city' and o.target_type = 'company' and lower(p.home_city) = lower(p_detail)
      union all
      select o.user_id from public.optins o
        where p_audience = 'market_followers' and o.market_id::text = p_detail
      union all
      select m.owner_id from public.markets m where p_audience = 'market_owners' and m.owner_id is not null
      union all
      select s.owner_id from public.storefronts s where p_audience = 'storefront_owners' and s.owner_id is not null and s.status = 'active'
    ) r where user_id is not null
  ), ins as (
    insert into public.notifications (user_id, title, body) select user_id, p_title, p_body from recipients returning 1
  )
  select count(*) into v_count from ins;
  insert into public.messages (sent_by, audience, audience_detail, channels, title, body, sent_at, recipient_count)
    values (auth.uid(), p_audience, p_detail, p_channels, p_title, p_body, now(), v_count);
  perform app.log('bulk_message', null, jsonb_build_object('audience', p_audience, 'detail', p_detail, 'recipients', v_count));
  return v_count;
end $$;

-- ---------------------------------------------------------------- delete my account
create or replace function app.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  update public.markets set owner_id = null, status = 'unclaimed' where owner_id = auth.uid();
  update public.storefronts set status = 'removed', owner_id = null where owner_id = auth.uid();
  delete from auth.users where id = auth.uid();
end $$;

-- ================================================================ lock down the app schema, then expose wrappers
revoke all on all functions in schema app from public, anon, authenticated;
grant usage on schema app to anon, authenticated;
grant execute on function app.is_admin(), app.owns_market(uuid), app.owns_storefront(uuid),
  app.owns_market_of_storefront(uuid), app.market_allows_sales(uuid),
  app.resolve_code(text), app.check_coupon(text), app.redeem_coupon(text, uuid, text), app.scan_code(text, double precision, double precision)
  to anon, authenticated;
grant execute on function app.create_permission_code(uuid), app.join_market(text, text, text, text, text, text, text, text, text),
  app.remove_storefront(uuid), app.set_staff_pin(uuid, text), app.claim_market(uuid),
  app.leave_review(uuid, uuid, integer), app.claim_offer(uuid), app.opt_in(text, uuid, uuid),
  app.market_stats(uuid), app.storefront_stats(uuid),
  app.admin_set_market_status(uuid, text, text), app.admin_hide_review(uuid, text),
  app.admin_create_game(text, date, timestamptz, timestamptz, text, boolean, uuid), app.admin_game_secret(uuid),
  app.admin_game_action(uuid, text, text, uuid, integer), app.admin_release_hint_now(uuid),
  app.admin_hint_match_count(integer[]), app.admin_send_message(text, text, text[], text, text),
  app.delete_my_account()
  to authenticated;

-- public wrappers (SECURITY INVOKER) the web app calls through supabase.rpc()
create function public.resolve_code(p_code text) returns jsonb language sql security invoker set search_path = '' as $$ select app.resolve_code(p_code) $$;
create function public.check_coupon(p_serial text) returns jsonb language sql security invoker set search_path = '' as $$ select app.check_coupon(p_serial) $$;
create function public.redeem_coupon(p_serial text, p_market_id uuid, p_pin text) returns jsonb language sql security invoker set search_path = '' as $$ select app.redeem_coupon(p_serial, p_market_id, p_pin) $$;
create function public.scan_code(p_code text, p_lat double precision default null, p_lng double precision default null) returns jsonb language sql security invoker set search_path = '' as $$ select app.scan_code(p_code, p_lat, p_lng) $$;
create function public.create_permission_code(p_market_id uuid) returns text language sql security invoker set search_path = '' as $$ select app.create_permission_code(p_market_id) $$;
create function public.join_market(p_code text, p_name text, p_booth text, p_first text, p_last text, p_email text, p_phone text, p_tax text default null, p_ein text default null) returns uuid language sql security invoker set search_path = '' as $$ select app.join_market(p_code, p_name, p_booth, p_first, p_last, p_email, p_phone, p_tax, p_ein) $$;
create function public.remove_storefront(p_storefront_id uuid) returns void language sql security invoker set search_path = '' as $$ select app.remove_storefront(p_storefront_id) $$;
create function public.set_staff_pin(p_market_id uuid, p_pin text) returns void language sql security invoker set search_path = '' as $$ select app.set_staff_pin(p_market_id, p_pin) $$;
create function public.claim_market(p_market_id uuid) returns void language sql security invoker set search_path = '' as $$ select app.claim_market(p_market_id) $$;
create function public.leave_review(p_stars integer, p_market_id uuid default null, p_storefront_id uuid default null) returns jsonb language sql security invoker set search_path = '' as $$ select app.leave_review(p_market_id, p_storefront_id, p_stars) $$;
create function public.claim_offer(p_offer_id uuid) returns text language sql security invoker set search_path = '' as $$ select app.claim_offer(p_offer_id) $$;
create function public.opt_in(p_target_type text, p_market_id uuid default null, p_storefront_id uuid default null) returns jsonb language sql security invoker set search_path = '' as $$ select app.opt_in(p_target_type, p_market_id, p_storefront_id) $$;
create function public.market_stats(p_market_id uuid) returns jsonb language sql security invoker set search_path = '' as $$ select app.market_stats(p_market_id) $$;
create function public.storefront_stats(p_storefront_id uuid) returns jsonb language sql security invoker set search_path = '' as $$ select app.storefront_stats(p_storefront_id) $$;
create function public.admin_set_market_status(p_market_id uuid, p_status text, p_reason text default null) returns void language sql security invoker set search_path = '' as $$ select app.admin_set_market_status(p_market_id, p_status, p_reason) $$;
create function public.admin_hide_review(p_review_id uuid, p_reason text default null) returns void language sql security invoker set search_path = '' as $$ select app.admin_hide_review(p_review_id, p_reason) $$;
create function public.admin_create_game(p_type text, p_date date, p_start timestamptz, p_end timestamptz, p_prize text, p_require_location boolean default true, p_storefront_id uuid default null) returns uuid language sql security invoker set search_path = '' as $$ select app.admin_create_game(p_type, p_date, p_start, p_end, p_prize, p_require_location, p_storefront_id) $$;
create function public.admin_game_secret(p_game_id uuid) returns jsonb language sql security invoker set search_path = '' as $$ select app.admin_game_secret(p_game_id) $$;
create function public.admin_game_action(p_game_id uuid, p_action text, p_reason text default null, p_storefront_id uuid default null, p_minutes integer default null) returns void language sql security invoker set search_path = '' as $$ select app.admin_game_action(p_game_id, p_action, p_reason, p_storefront_id, p_minutes) $$;
create function public.admin_release_hint_now(p_hint_id uuid) returns void language sql security invoker set search_path = '' as $$ select app.admin_release_hint_now(p_hint_id) $$;
create function public.admin_hint_match_count(p_category_ids integer[]) returns integer language sql security invoker set search_path = '' as $$ select app.admin_hint_match_count(p_category_ids) $$;
create function public.admin_send_message(p_audience text, p_title text, p_body text, p_detail text default null, p_channels text[] default '{push,email}') returns integer language sql security invoker set search_path = '' as $$ select app.admin_send_message(p_audience, p_detail, p_channels, p_title, p_body) $$;

create function public.delete_my_account() returns void language sql security invoker set search_path = '' as $$ select app.delete_my_account() $$;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.resolve_code(text), public.check_coupon(text), public.redeem_coupon(text, uuid, text),
  public.scan_code(text, double precision, double precision) to anon, authenticated;
grant execute on function public.create_permission_code(uuid), public.join_market(text, text, text, text, text, text, text, text, text),
  public.remove_storefront(uuid), public.set_staff_pin(uuid, text), public.claim_market(uuid),
  public.leave_review(integer, uuid, uuid), public.claim_offer(uuid), public.opt_in(text, uuid, uuid),
  public.market_stats(uuid), public.storefront_stats(uuid),
  public.admin_set_market_status(uuid, text, text), public.admin_hide_review(uuid, text),
  public.admin_create_game(text, date, timestamptz, timestamptz, text, boolean, uuid), public.admin_game_secret(uuid),
  public.admin_game_action(uuid, text, text, uuid, integer), public.admin_release_hint_now(uuid),
  public.admin_hint_match_count(integer[]), public.admin_send_message(text, text, text, text, text[]),
  public.delete_my_account()
  to authenticated;
