-- A Market owner can remove a booth only after the booth's own service has ended (lapsed or canceled).
-- The booth owner can always leave; admins can always remove (and it is logged).
create or replace function app.remove_storefront(p_storefront_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_state text; v_owner uuid; v_name text; v_market text;
begin
  select s.subscription_status, s.owner_id, s.name, m.name into v_state, v_owner, v_name, v_market
    from public.storefronts s join public.markets m on m.id = s.market_id where s.id = p_storefront_id;
  if v_name is null then raise exception 'Storefront not found'; end if;

  if app.owns_storefront(p_storefront_id) or app.is_admin() then
    null;
  elsif app.owns_market_of_storefront(p_storefront_id) then
    if v_state not in ('lapsed','canceled') then
      raise exception 'You can remove a booth only after its Treasure Route service has ended. % is still % on its own plan.',
        v_name, case v_state when 'past_due' then 'in its 7-day payment window' else 'active' end;
    end if;
  else
    raise exception 'Not allowed';
  end if;

  update public.storefronts set status = 'removed' where id = p_storefront_id;
  if app.is_admin() and not app.owns_storefront(p_storefront_id) then
    perform app.log('storefront_removed', null, jsonb_build_object('storefront_id', p_storefront_id));
  end if;
  if v_owner is not null and v_owner is distinct from auth.uid() then
    insert into public.notifications (user_id, title, body)
      values (v_owner, v_name || ' was removed from ' || v_market,
              'Your booth listing is no longer on Treasure Route. Your information is saved; contact Treasure Route if you think this is a mistake.');
  end if;
end $$;
