-- People with Holds: Edit can look up items to hold, and everyone with Holds can read the Market's hold settings.
drop policy "team: read items" on public.vm_items;
create policy "team: read items" on public.vm_items for select to authenticated
  using (app.can(market_id, 'inventory', 'view') or app.can(market_id, 'checkout', 'edit') or app.can(market_id, 'holds', 'edit'));
drop policy "team: read settings" on public.vm_settings;
create policy "team: read settings" on public.vm_settings for select to authenticated
  using (app.can(market_id, 'checkout', 'view') or app.can(market_id, 'inventory', 'view') or app.can(market_id, 'holds', 'view'));

-- Holds: Manage sets the hold and layaway rules.
create or replace function app.hold_save_settings(p_market_id uuid, p_hold_days integer, p_layaway_days integer, p_min_deposit_pct numeric, p_fee_cents integer, p_policy text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.can(p_market_id, 'holds', 'manage') then raise exception 'You need Holds: Manage to change these settings'; end if;
  insert into public.vm_settings (market_id) values (p_market_id) on conflict do nothing;
  update public.vm_settings set hold_days = p_hold_days, layaway_days = p_layaway_days, layaway_min_deposit_pct = p_min_deposit_pct,
    layaway_fee_cents = p_fee_cents, layaway_policy = nullif(left(trim(p_policy), 600), '') where market_id = p_market_id;
end $$;
revoke execute on function app.hold_save_settings(uuid, integer, integer, numeric, integer, text) from public, anon;
grant execute on function app.hold_save_settings(uuid, integer, integer, numeric, integer, text) to authenticated;
create function public.hold_save_settings(p_market_id uuid, p_hold_days integer, p_layaway_days integer, p_min_deposit_pct numeric, p_fee_cents integer, p_policy text)
  returns void language sql security invoker set search_path = '' as $$ select app.hold_save_settings(p_market_id, p_hold_days, p_layaway_days, p_min_deposit_pct, p_fee_cents, p_policy) $$;
revoke execute on function public.hold_save_settings(uuid, integer, integer, numeric, integer, text) from public, anon;
grant execute on function public.hold_save_settings(uuid, integer, integer, numeric, integer, text) to authenticated;
