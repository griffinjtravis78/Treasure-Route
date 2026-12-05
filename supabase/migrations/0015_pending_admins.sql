-- Admin access waiting for someone who has not signed up yet; granted automatically when that email creates an account.
create table app.pending_admins (email text primary key, added_at timestamptz not null default now());
insert into app.pending_admins (email) values ('anjtravel2022@gmail.com') on conflict do nothing;

create or replace function app.grant_pending_admin() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_email text;
begin
  select lower(email) into v_email from auth.users where id = new.id;
  if exists (select 1 from app.pending_admins where email = v_email) then
    update public.profiles set is_admin = true where id = new.id;
    delete from app.pending_admins where email = v_email;
    insert into public.admin_log (action, reason, details) values ('admin_grant', 'Pending admin signed up', jsonb_build_object('email', v_email));
  end if;
  return new;
end $$;
revoke all on function app.grant_pending_admin() from public, anon, authenticated;
create trigger profiles_grant_pending_admin after insert on public.profiles for each row execute function app.grant_pending_admin();
