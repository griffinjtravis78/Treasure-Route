-- Anonymous sign-ins exist only so a tablet can become a Market register. Supabase gives anonymous users the
-- 'authenticated' role, so this keeps them out of everything a real account can do:
--   * shopper actions (games, offers, reviews, claims, sign-ups, tickets, ads, messages) refuse any anonymous user;
--   * table writes and file uploads from an anonymous user are refused unless that device is a paired register.

create or replace function app.is_anon() returns boolean
language sql stable set search_path = '' as $$
  select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
$$;

create or replace function app.is_paired_register() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.vm_registers r where r.user_id = auth.uid())
$$;

-- True for every real account, and for an anonymous account only when it is a paired register.
create or replace function app.anon_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select not app.is_anon() or app.is_paired_register()
$$;

create or replace function app.deny_anon() returns void
language plpgsql stable set search_path = '' as $$
begin
  if app.is_anon() then raise exception 'Sign in with a Treasure Route account to do this' using errcode = '42501'; end if;
end $$;

revoke execute on function app.is_anon(), app.is_paired_register(), app.anon_ok(), app.deny_anon() from public, anon;
grant execute on function app.is_anon(), app.is_paired_register(), app.anon_ok(), app.deny_anon() to authenticated;

-- Shopper-only public functions: put app.deny_anon() in front of each one's body.
do $$
declare f record; d text; n int := 0;
begin
  for f in
    select p.oid, p.proname from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public' and p.proname in ('bingo_claim', 'bingo_join', 'claim_market', 'claim_offer', 'join_market', 'leave_review', 'opt_in',
      'redeem_bonus_month', 'request_ad', 'scan_code', 'send_seller_message', 'set_signup_source', 'open_ticket', 'reply_ticket', 'delete_my_account',
      'remove_storefront', 'vendor_report_problem', 'vendor_respond_audit', 'social_submit', 'create_permission_code')
  loop
    d := pg_get_functiondef(f.oid);
    if position('app.deny_anon()' in d) > 0 then continue; end if;
    if d ~ 'LANGUAGE sql' then
      d := regexp_replace(d, 'AS \$function\$', 'AS $function$ select app.deny_anon(); ');
    elsif d ~ 'LANGUAGE plpgsql' then
      d := regexp_replace(d, '(AS \$function\$.*?\mbegin\M)', '\1 perform app.deny_anon(); ', 'i');
    else
      raise exception 'Unexpected language for %', f.proname;
    end if;
    execute d; n := n + 1;
  end loop;
  raise notice 'Guarded % shopper functions', n;
end $$;

-- Table writes: anonymous users may write only as a paired register (the clerk functions check the clerk's access).
do $$
declare t record;
begin
  for t in
    select c.relname from pg_class c join pg_namespace s on s.oid = c.relnamespace
    where s.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
  loop
    execute format('drop policy if exists "no anonymous inserts" on public.%I', t.relname);
    execute format('drop policy if exists "no anonymous updates" on public.%I', t.relname);
    execute format('drop policy if exists "no anonymous deletes" on public.%I', t.relname);
    execute format('create policy "no anonymous inserts" on public.%I as restrictive for insert to authenticated with check ((select app.anon_ok()))', t.relname);
    execute format('create policy "no anonymous updates" on public.%I as restrictive for update to authenticated using ((select app.anon_ok())) with check ((select app.anon_ok()))', t.relname);
    execute format('create policy "no anonymous deletes" on public.%I as restrictive for delete to authenticated using ((select app.anon_ok()))', t.relname);
  end loop;
end $$;

-- File uploads: same rule.
drop policy if exists "no anonymous uploads" on storage.objects;
drop policy if exists "no anonymous file changes" on storage.objects;
drop policy if exists "no anonymous file deletes" on storage.objects;
create policy "no anonymous uploads" on storage.objects as restrictive for insert to authenticated with check ((select app.anon_ok()));
create policy "no anonymous file changes" on storage.objects as restrictive for update to authenticated using ((select app.anon_ok())) with check ((select app.anon_ok()));
create policy "no anonymous file deletes" on storage.objects as restrictive for delete to authenticated using ((select app.anon_ok()));
