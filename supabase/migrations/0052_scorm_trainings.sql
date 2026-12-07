-- SCORM trainings. Treasure Route admins upload SCORM 1.2 / 2004 packages and choose who takes them:
-- Market owners, Market team members (including clerks on a register) and Storefront owners.
-- Files live in the public "scorm" storage bucket under <training id>/... and are served to the player from
-- learn.mytreasureroute.com (a small Cloudflare Worker that sets the right file types and connects the course to the player).
-- Progress is kept per person: their own login, or the team member unlocked on a register.

create table public.tr_trainings (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  description text check (char_length(description) <= 1000),
  scorm_version text not null check (scorm_version in ('1.2', '2004')),
  launch_path text not null check (launch_path !~ '(^/|\.\./|^\.\.$)' and char_length(launch_path) <= 500),
  file_count integer not null default 0, size_bytes bigint not null default 0,
  audiences text[] not null default '{}' check (audiences <@ array['market_owner','market_staff','storefront_owner']::text[]),
  required boolean not null default false,
  minutes integer check (minutes between 1 and 600),
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  sort integer not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table public.tr_training_progress (
  id uuid primary key default gen_random_uuid(),
  training_id uuid not null references public.tr_trainings(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  staff_id uuid references public.market_staff(id) on delete cascade,
  market_id uuid references public.markets(id) on delete set null,
  status text not null default 'not attempted' check (status in ('not attempted', 'browsed', 'incomplete', 'completed', 'passed', 'failed')),
  score numeric(6,2),
  cmi jsonb,
  total_seconds integer not null default 0,
  opens integer not null default 0,
  first_opened_at timestamptz not null default now(), last_opened_at timestamptz not null default now(), completed_at timestamptz,
  check ((user_id is null) <> (staff_id is null))
);
create unique index tr_progress_user_uq on public.tr_training_progress(training_id, user_id) where user_id is not null;
create unique index tr_progress_staff_uq on public.tr_training_progress(training_id, staff_id) where staff_id is not null;

alter table public.tr_trainings enable row level security;
alter table public.tr_training_progress enable row level security;
create policy "admins see trainings" on public.tr_trainings for select to authenticated using (app.is_admin());
create policy "admins see training progress" on public.tr_training_progress for select to authenticated using (app.is_admin());
revoke insert, update, delete on public.tr_trainings, public.tr_training_progress from anon, authenticated;
revoke select on public.tr_trainings, public.tr_training_progress from anon;

-- ---------- storage: public read (served through learn.mytreasureroute.com), only admins write ----------
insert into storage.buckets (id, name, public, file_size_limit)
values ('scorm', 'scorm', true, 104857600)
on conflict (id) do update set public = true, file_size_limit = 104857600;
create policy "admins upload scorm files" on storage.objects for insert to authenticated with check (bucket_id = 'scorm' and app.is_admin());
create policy "admins change scorm files" on storage.objects for update to authenticated using (bucket_id = 'scorm' and app.is_admin()) with check (bucket_id = 'scorm' and app.is_admin());
create policy "admins delete scorm files" on storage.objects for delete to authenticated using (bucket_id = 'scorm' and app.is_admin());
create policy "admins list scorm files" on storage.objects for select to authenticated using (bucket_id = 'scorm' and app.is_admin());

-- ---------- who is learning ----------
-- Roles the signed-in person (or the clerk unlocked on this register) takes trainings as.
create or replace function app.my_training_roles() returns text[]
language sql stable security definer set search_path = '' as $$
  select case when app.acting_staff() is not null then array['market_staff'] else array_remove(array[
    case when exists (select 1 from public.markets where owner_id = auth.uid()) then 'market_owner' end,
    case when exists (select 1 from public.market_staff s where s.email is not null and s.email = lower(auth.jwt() ->> 'email')
      and coalesce((auth.jwt() ->> 'email_verified')::boolean, (select u.email_confirmed_at is not null from auth.users u where u.id = auth.uid()), false)) then 'market_staff' end,
    case when exists (select 1 from public.storefronts where owner_id = auth.uid()) then 'storefront_owner' end], null) end
$$;

-- The progress row that belongs to the current learner, or null.
create or replace function app.my_training_progress(p_training_id uuid) returns public.tr_training_progress
language sql stable security definer set search_path = '' as $$
  select p.* from public.tr_training_progress p
  where p.training_id = p_training_id and (case when app.acting_staff() is not null then p.staff_id = app.acting_staff() else p.user_id = auth.uid() end)
$$;

create or replace function app.can_take_training(t public.tr_trainings) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_admin() or (t.status = 'published' and t.audiences && app.my_training_roles())
$$;

-- ---------- learner ----------
create or replace function app.my_trainings() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'description', t.description, 'required', t.required, 'minutes', t.minutes,
    'audiences', t.audiences, 'status', coalesce(p.status, 'not attempted'), 'score', p.score, 'completed_at', p.completed_at, 'last_opened_at', p.last_opened_at)
    order by t.required desc, t.sort, t.title), '[]')
  from public.tr_trainings t left join lateral (select * from app.my_training_progress(t.id)) p on true
  where t.status = 'published' and t.audiences && app.my_training_roles()
$$;

-- Open a training: returns how to launch it and the learner's saved place.
create or replace function app.training_open(p_training_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.tr_trainings; p public.tr_training_progress; v_staff uuid := app.acting_staff();
begin
  if auth.uid() is null then raise exception 'Please sign in'; end if;
  select * into t from public.tr_trainings where id = p_training_id;
  if not found or not app.can_take_training(t) then raise exception 'This training is not available to you'; end if;
  p := app.my_training_progress(t.id);
  if p.id is null then
    insert into public.tr_training_progress (training_id, user_id, staff_id, market_id, opens)
      values (t.id, case when v_staff is null then auth.uid() end, v_staff, (select market_id from public.market_staff where id = v_staff), 1) returning * into p;
  else
    update public.tr_training_progress set opens = opens + 1, last_opened_at = now() where id = p.id returning * into p;
  end if;
  return jsonb_build_object('id', t.id, 'title', t.title, 'scorm_version', t.scorm_version, 'launch_path', t.launch_path,
    'status', p.status, 'cmi', p.cmi, 'preview', t.status <> 'published');
end $$;

-- Save the learner's place and result. Completion never goes backwards.
create or replace function app.training_save(p_training_id uuid, p_cmi jsonb, p_status text, p_score numeric, p_session_seconds integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.tr_training_progress; v_status text := lower(coalesce(p_status, 'incomplete')); v_done boolean;
begin
  p := app.my_training_progress(p_training_id);
  if p.id is null then raise exception 'Open the training first'; end if;
  if v_status = 'unknown' or v_status not in ('not attempted', 'browsed', 'incomplete', 'completed', 'passed', 'failed') then v_status := 'incomplete'; end if;
  if pg_column_size(p_cmi) > 2000000 then raise exception 'Too much course data'; end if;
  -- A finished result is kept: passed beats completed/failed, completed beats incomplete.
  if p.status = 'passed' or (p.status in ('completed', 'failed') and v_status in ('not attempted', 'browsed', 'incomplete')) then v_status := p.status; end if;
  v_done := v_status in ('completed', 'passed');
  update public.tr_training_progress set cmi = p_cmi, status = v_status,
    score = coalesce(case when p_score between -1000 and 1000 then p_score end, score),
    total_seconds = total_seconds + least(greatest(coalesce(p_session_seconds, 0), 0), 14400),
    completed_at = case when v_done then coalesce(completed_at, now()) else completed_at end, last_opened_at = now()
  where id = p.id;
  return jsonb_build_object('status', v_status, 'completed', v_done);
end $$;

-- Market owners: how their team is doing on team trainings.
create or replace function app.market_training_report(p_market_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('staff_id', s.id, 'name', coalesce(s.name, s.email), 'title', s.title,
    'trainings', (select coalesce(jsonb_agg(jsonb_build_object('training_id', t.id, 'title', t.title, 'required', t.required,
        'status', coalesce(p.status, 'not attempted'), 'completed_at', p.completed_at) order by t.required desc, t.sort, t.title), '[]')
      from public.tr_trainings t
      left join public.tr_training_progress p on p.training_id = t.id and (p.staff_id = s.id
        or (p.user_id is not null and p.user_id = (select u.id from auth.users u where s.email is not null and lower(u.email) = s.email limit 1)))
      where t.status = 'published' and 'market_staff' = any(t.audiences))) order by lower(coalesce(s.name, s.email))), '[]')
  from public.market_staff s where s.market_id = p_market_id and (app.owns_market(p_market_id) or app.is_admin())
$$;

-- ---------- admin ----------
create or replace function app.admin_training_save(p_id uuid, p_title text, p_description text, p_version text, p_launch text,
  p_audiences text[], p_required boolean, p_minutes integer, p_file_count integer, p_size bigint) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_id;
begin
  if not app.is_admin() then raise exception 'Admins only'; end if;
  if v_id is null then
    insert into public.tr_trainings (title, description, scorm_version, launch_path, audiences, required, minutes, file_count, size_bytes, created_by)
      values (trim(p_title), nullif(trim(p_description), ''), p_version, p_launch, coalesce(p_audiences, '{}'), coalesce(p_required, false), p_minutes,
              coalesce(p_file_count, 0), coalesce(p_size, 0), auth.uid()) returning id into v_id;
  else
    update public.tr_trainings set title = trim(p_title), description = nullif(trim(p_description), ''), audiences = coalesce(p_audiences, '{}'),
      required = coalesce(p_required, false), minutes = p_minutes, updated_at = now(),
      scorm_version = coalesce(p_version, scorm_version), launch_path = coalesce(p_launch, launch_path),
      file_count = coalesce(p_file_count, file_count), size_bytes = coalesce(p_size, size_bytes)
    where id = v_id;
    if not found then raise exception 'Training not found'; end if;
  end if;
  perform app.log('training_saved', null, jsonb_build_object('training_id', v_id, 'title', p_title));
  return v_id;
end $$;

create or replace function app.admin_training_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_admin() then raise exception 'Admins only'; end if;
  if p_status = 'published' and (select file_count from public.tr_trainings where id = p_id) = 0 then raise exception 'Upload the course files first'; end if;
  update public.tr_trainings set status = p_status, updated_at = now() where id = p_id;
  if not found then raise exception 'Training not found'; end if;
  perform app.log('training_status', null, jsonb_build_object('training_id', p_id, 'status', p_status));
end $$;

create or replace function app.admin_training_delete(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_admin() then raise exception 'Admins only'; end if;
  delete from public.tr_trainings where id = p_id;
  perform app.log('training_deleted', null, jsonb_build_object('training_id', p_id));
end $$;

create or replace function app.admin_training_report(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'name', coalesce(case when p.staff_id is not null then s.name end, nullif(concat_ws(' ', pr.first_name, pr.last_name), ''), pr.email, s.email, 'Learner'),
    'email', coalesce(pr.email, s.email), 'via', case when p.staff_id is not null then 'register' else 'own login' end,
    'market', mk.name, 'status', p.status, 'score', p.score, 'minutes', round(p.total_seconds / 60.0),
    'opens', p.opens, 'last_opened_at', p.last_opened_at, 'completed_at', p.completed_at) order by p.last_opened_at desc), '[]')
  from public.tr_training_progress p
  left join public.profiles pr on pr.id = p.user_id
  left join public.market_staff s on s.id = p.staff_id
  left join public.markets mk on mk.id = coalesce(p.market_id, s.market_id)
  where p.training_id = p_id and app.is_admin()
$$;

-- ---------- grants and public wrappers ----------
revoke execute on function app.my_training_roles(), app.my_training_progress(uuid), app.can_take_training(public.tr_trainings), app.my_trainings(), app.training_open(uuid),
  app.training_save(uuid, jsonb, text, numeric, integer), app.market_training_report(uuid),
  app.admin_training_save(uuid, text, text, text, text, text[], boolean, integer, integer, bigint), app.admin_training_status(uuid, text), app.admin_training_delete(uuid), app.admin_training_report(uuid) from public, anon;
grant execute on function app.my_training_roles(), app.my_training_progress(uuid), app.can_take_training(public.tr_trainings), app.my_trainings(), app.training_open(uuid),
  app.training_save(uuid, jsonb, text, numeric, integer), app.market_training_report(uuid),
  app.admin_training_save(uuid, text, text, text, text, text[], boolean, integer, integer, bigint), app.admin_training_status(uuid, text), app.admin_training_delete(uuid), app.admin_training_report(uuid) to authenticated;

create function public.my_trainings() returns jsonb language sql security invoker set search_path = '' as $$ select app.my_trainings() $$;
create function public.training_open(p_training_id uuid) returns jsonb language sql security invoker set search_path = '' as $$ select app.training_open(p_training_id) $$;
create function public.training_save(p_training_id uuid, p_cmi jsonb, p_status text, p_score numeric default null, p_session_seconds integer default 0) returns jsonb
  language sql security invoker set search_path = '' as $$ select app.training_save(p_training_id, p_cmi, p_status, p_score, p_session_seconds) $$;
create function public.market_training_report(p_market_id uuid) returns jsonb language sql security invoker set search_path = '' as $$ select app.market_training_report(p_market_id) $$;
create function public.admin_training_save(p_id uuid, p_title text, p_description text, p_version text, p_launch text, p_audiences text[], p_required boolean, p_minutes integer,
  p_file_count integer, p_size bigint) returns uuid language sql security invoker set search_path = '' as $$
  select app.admin_training_save(p_id, p_title, p_description, p_version, p_launch, p_audiences, p_required, p_minutes, p_file_count, p_size) $$;
create function public.admin_training_status(p_id uuid, p_status text) returns void language sql security invoker set search_path = '' as $$ select app.admin_training_status(p_id, p_status) $$;
create function public.admin_training_delete(p_id uuid) returns void language sql security invoker set search_path = '' as $$ select app.admin_training_delete(p_id) $$;
create function public.admin_training_report(p_id uuid) returns jsonb language sql security invoker set search_path = '' as $$ select app.admin_training_report(p_id) $$;
revoke execute on function public.my_trainings(), public.training_open(uuid), public.training_save(uuid, jsonb, text, numeric, integer), public.market_training_report(uuid),
  public.admin_training_save(uuid, text, text, text, text, text[], boolean, integer, integer, bigint), public.admin_training_status(uuid, text), public.admin_training_delete(uuid),
  public.admin_training_report(uuid) from public, anon;
grant execute on function public.my_trainings(), public.training_open(uuid), public.training_save(uuid, jsonb, text, numeric, integer), public.market_training_report(uuid),
  public.admin_training_save(uuid, text, text, text, text, text[], boolean, integer, integer, bigint), public.admin_training_status(uuid, text), public.admin_training_delete(uuid),
  public.admin_training_report(uuid) to authenticated;
