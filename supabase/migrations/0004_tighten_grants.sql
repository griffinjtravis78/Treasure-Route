-- The project's default privileges grant ALL on new public tables to anon and authenticated.
-- Start from nothing, then grant only what the app needs (RLS still applies on top).
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated, public;

grant select on public.markets, public.market_hours, public.categories, public.storefronts,
  public.storefront_categories, public.products, public.offers, public.reviews, public.stops,
  public.games, public.game_hints to anon, authenticated;
grant insert on public.market_waitlist to anon, authenticated;

grant select on public.profiles, public.storefront_private, public.permission_codes, public.follows,
  public.optins, public.coupons, public.game_scans, public.admin_log, public.messages,
  public.notifications, public.saved_routes, public.market_waitlist to authenticated;
grant update (first_name, last_name, home_city, home_state, home_zip, age_confirmed) on public.profiles to authenticated;
grant insert (owner_id, name, street, city, state, zip, website, email, phone, lat, lng, sq_ft, vendor_count, photo_url, status)
  on public.markets to authenticated;
grant update (name, street, city, state, zip, website, email, phone, lat, lng, sq_ft, vendor_count, photo_url, allow_vendor_sales)
  on public.markets to authenticated;
grant insert, update, delete on public.market_hours to authenticated;
grant update (name, booth_number, description) on public.storefronts to authenticated;
grant update (first_name, last_name, email, phone, sales_tax_number, ein) on public.storefront_private to authenticated;
grant insert, delete on public.storefront_categories to authenticated;
grant insert, update, delete on public.products to authenticated;
grant insert (storefront_id, kind, title, percent_off, terms, starts_on, ends_on, active), delete on public.offers to authenticated;
grant update (title, percent_off, terms, starts_on, ends_on, active) on public.offers to authenticated;
grant insert, delete on public.follows, public.saved_routes to authenticated;
grant delete on public.optins to authenticated;
grant insert, update on public.stops to authenticated;
grant insert, delete on public.game_hints to authenticated;
grant update (read_at) on public.notifications to authenticated;
