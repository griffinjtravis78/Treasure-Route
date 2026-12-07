-- Social media (phase 1): Market owners and Storefront owners write posts once, preview them for each network,
-- schedule them on a calendar and post them with "Copy and open". Vendors can submit posts for the Market's page;
-- the Market approves, edits or declines them. Direct posting through each network's API comes in a later phase.

insert into public.features (key, name, description, status)
values ('social', 'Social media', 'Write posts once, preview them for Facebook, Instagram, Google, Pinterest and TikTok, schedule them on a calendar, and approve posts your vendors submit.', 'pilot')
on conflict (key) do nothing;

insert into public.feature_grants (feature_key, market_id, note, granted_by)
select 'social', 'b0000000-0000-4000-8000-000000000001', 'Pilot Market',
  (select granted_by from public.feature_grants where market_id = 'b0000000-0000-4000-8000-000000000001' and granted_by is not null limit 1)
where not exists (select 1 from public.feature_grants where feature_key = 'social' and market_id = 'b0000000-0000-4000-8000-000000000001');

-- 'social' becomes a module the owner can give team members access to.
do $$ declare d text; begin
  d := pg_get_functiondef('app.clean_perms(jsonb)'::regprocedure);
  if position($a$'pricing','facilities')$a$ in d) = 0 then raise exception 'Text not found in clean_perms'; end if;
  execute replace(d, $a$'pricing','facilities')$a$, $a$'pricing','facilities','social')$a$);
  d := pg_get_functiondef('app.my_market_access()'::regprocedure);
  if position($a$'facilities','training']$a$ in d) = 0 then raise exception 'Text not found in my_market_access'; end if;
  execute replace(d, $a$'facilities','training']$a$, $a$'facilities','training','social']$a$);
end $$;

create table public.social_posts (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets(id) on delete cascade,
  storefront_id uuid references public.storefronts(id) on delete cascade,
  scope text not null check (scope in ('market', 'storefront')),
  body text not null default '' check (char_length(body) <= 3000),
  link_url text check (char_length(link_url) <= 500),
  images text[] not null default '{}' check (cardinality(images) <= 4),
  template text check (char_length(template) <= 40),
  networks text[] not null default '{}' check (networks <@ array['facebook','instagram','google','pinterest','tiktok']),
  scheduled_for timestamptz,
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'posted')),
  posted jsonb not null default '{}',
  share_status text check (share_status in ('submitted', 'approved', 'declined')),
  share_note text check (char_length(share_note) <= 300),
  shared_post_id uuid references public.social_posts(id) on delete set null,
  source_post_id uuid references public.social_posts(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  staff_id uuid references public.market_staff(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((scope = 'market') = (storefront_id is null))
);
create index social_posts_market_idx on public.social_posts (market_id, scheduled_for);
create index social_posts_storefront_idx on public.social_posts (storefront_id, scheduled_for) where storefront_id is not null;

alter table public.social_posts enable row level security;
create policy "social posts: market team and storefront owner read" on public.social_posts for select to authenticated using (
  (scope = 'market' and app.can(market_id, 'social', 'view'))
  or (scope = 'storefront' and (app.owns_storefront(storefront_id) or (share_status is not null and app.can(market_id, 'social', 'view'))))
  or app.is_admin());
revoke insert, update, delete on public.social_posts from anon, authenticated;
grant select on public.social_posts to authenticated;

-- Who may write: the Market team at Edit (Market posts) or the Storefront's owner (their own posts) while the module is on.
create or replace function app.social_can_write(p_scope text, p_market_id uuid, p_storefront_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case p_scope
    when 'market' then app.can(p_market_id, 'social', 'edit')
    when 'storefront' then app.owns_storefront(p_storefront_id) and app.module_on('social', p_market_id)
      and exists (select 1 from public.storefronts s where s.id = p_storefront_id and s.market_id = p_market_id)
    else false end
$$;

create or replace function app.social_status(p_scheduled timestamptz, p_networks text[], p_posted jsonb) returns text
language sql immutable set search_path = '' as $$
  select case when cardinality(p_networks) > 0 and (select bool_and(p_posted ? n) from unnest(p_networks) n) then 'posted'
              when p_scheduled is not null then 'scheduled' else 'draft' end
$$;

-- Create or update a post. p_owner_id is the Market id (scope market) or the Storefront id (scope storefront).
create or replace function app.social_save(p_id uuid, p_scope text, p_owner_id uuid, p_body text, p_link text, p_images text[],
  p_template text, p_networks text[], p_scheduled_for timestamptz) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_market uuid; v_sf uuid; p public.social_posts; v_imgs text[] := coalesce(p_images, '{}'); v_nets text[];
begin
  if p_scope = 'market' then v_market := p_owner_id;
  elsif p_scope = 'storefront' then v_sf := p_owner_id; select market_id into v_market from public.storefronts where id = p_owner_id;
  else raise exception 'Unknown post type'; end if;
  if v_market is null or not app.social_can_write(p_scope, v_market, v_sf) then raise exception 'You can''t post for this account'; end if;
  if exists (select 1 from unnest(v_imgs) u where u !~ '^https://' or char_length(u) > 500) then raise exception 'Photos must be uploaded here'; end if;
  if coalesce(trim(p_link), '') <> '' and p_link !~ '^https?://' then raise exception 'The link must start with https://'; end if;
  select coalesce(array_agg(distinct n), '{}') into v_nets from unnest(coalesce(p_networks, '{}')) n;
  if p_id is null then
    insert into public.social_posts (market_id, storefront_id, scope, body, link_url, images, template, networks, scheduled_for, status, created_by, staff_id)
      values (v_market, v_sf, p_scope, left(coalesce(p_body, ''), 3000), nullif(trim(p_link), ''), v_imgs, nullif(p_template, ''), v_nets, p_scheduled_for,
        app.social_status(p_scheduled_for, v_nets, '{}'), auth.uid(), app.my_staff_id(v_market)) returning * into p;
  else
    select * into p from public.social_posts where id = p_id for update;
    if not found or p.scope <> p_scope or p.market_id <> v_market or p.storefront_id is distinct from v_sf then raise exception 'Post not found'; end if;
    update public.social_posts set body = left(coalesce(p_body, ''), 3000), link_url = nullif(trim(p_link), ''), images = v_imgs, template = nullif(p_template, ''),
      networks = v_nets, scheduled_for = p_scheduled_for, posted = (select coalesce(jsonb_object_agg(k, v), '{}') from jsonb_each(p.posted) e(k, v) where k = any(v_nets)),
      status = app.social_status(p_scheduled_for, v_nets, (select coalesce(jsonb_object_agg(k, v), '{}') from jsonb_each(p.posted) e(k, v) where k = any(v_nets))),
      share_status = case when p.share_status = 'declined' then null else p.share_status end, updated_at = now()
      where id = p_id returning * into p;
  end if;
  return p.id;
end $$;

create or replace function app.social_delete(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.social_posts;
begin
  select * into p from public.social_posts where id = p_id;
  if not found or not app.social_can_write(p.scope, p.market_id, p.storefront_id) then raise exception 'Post not found'; end if;
  delete from public.social_posts where id = p_id;
end $$;

-- "I posted it" on one network (or undo).
create or replace function app.social_mark_posted(p_id uuid, p_network text, p_posted boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare p public.social_posts; v jsonb;
begin
  select * into p from public.social_posts where id = p_id for update;
  if not found or not app.social_can_write(p.scope, p.market_id, p.storefront_id) then raise exception 'Post not found'; end if;
  if not p_network = any(p.networks) then raise exception 'That network is not on this post'; end if;
  v := case when p_posted then p.posted || jsonb_build_object(p_network, now()) else p.posted - p_network end;
  update public.social_posts set posted = v, status = app.social_status(p.scheduled_for, p.networks, v), updated_at = now() where id = p_id;
  return app.social_status(p.scheduled_for, p.networks, v);
end $$;

-- A vendor sends their post to the Market for its page.
create or replace function app.social_submit(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.social_posts;
begin
  select * into p from public.social_posts where id = p_id for update;
  if not found or p.scope <> 'storefront' or not app.owns_storefront(p.storefront_id) then raise exception 'Post not found'; end if;
  if not app.module_on('social', p.market_id) then raise exception 'Your Market is not using Social right now'; end if;
  if coalesce(trim(p.body), '') = '' then raise exception 'Write the post first'; end if;
  update public.social_posts set share_status = 'submitted', share_note = null, updated_at = now() where id = p_id;
end $$;

-- The Market approves a vendor's post (it becomes a Market draft to schedule) or declines it with a note.
create or replace function app.social_review(p_id uuid, p_approve boolean, p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare p public.social_posts; v_new uuid; v_sf text;
begin
  select * into p from public.social_posts where id = p_id for update;
  if not found or p.scope <> 'storefront' or p.share_status is distinct from 'submitted' then raise exception 'That post is not waiting for review'; end if;
  if not app.can(p.market_id, 'social', 'manage') then raise exception 'Approving vendor posts needs Social: Manage'; end if;
  if p_approve then
    select name into v_sf from public.storefronts where id = p.storefront_id;
    insert into public.social_posts (market_id, scope, body, link_url, images, template, networks, created_by, staff_id, source_post_id)
      values (p.market_id, 'market', left('From ' || v_sf || ': ' || p.body, 3000), p.link_url, p.images, 'vendor_share', p.networks, auth.uid(), app.my_staff_id(p.market_id), p.id)
      returning id into v_new;
    update public.social_posts set share_status = 'approved', share_note = nullif(left(trim(p_note), 300), ''), shared_post_id = v_new, updated_at = now() where id = p_id;
  else
    update public.social_posts set share_status = 'declined', share_note = nullif(left(trim(p_note), 300), ''), updated_at = now() where id = p_id;
  end if;
  return v_new;
end $$;

revoke execute on function app.social_can_write(text, uuid, uuid), app.social_save(uuid, text, uuid, text, text, text[], text, text[], timestamptz), app.social_delete(uuid),
  app.social_mark_posted(uuid, text, boolean), app.social_submit(uuid), app.social_review(uuid, boolean, text) from public, anon;
grant execute on function app.social_can_write(text, uuid, uuid), app.social_save(uuid, text, uuid, text, text, text[], text, text[], timestamptz), app.social_delete(uuid),
  app.social_mark_posted(uuid, text, boolean), app.social_submit(uuid), app.social_review(uuid, boolean, text) to authenticated;

create function public.social_save(p_id uuid, p_scope text, p_owner_id uuid, p_body text, p_link text, p_images text[], p_template text, p_networks text[], p_scheduled_for timestamptz)
  returns uuid language sql security invoker set search_path = '' as $$ select app.social_save(p_id, p_scope, p_owner_id, p_body, p_link, p_images, p_template, p_networks, p_scheduled_for) $$;
create function public.social_delete(p_id uuid) returns void language sql security invoker set search_path = '' as $$ select app.social_delete(p_id) $$;
create function public.social_mark_posted(p_id uuid, p_network text, p_posted boolean) returns text language sql security invoker set search_path = '' as $$ select app.social_mark_posted(p_id, p_network, p_posted) $$;
create function public.social_submit(p_id uuid) returns void language sql security invoker set search_path = '' as $$ select app.social_submit(p_id) $$;
create function public.social_review(p_id uuid, p_approve boolean, p_note text) returns uuid language sql security invoker set search_path = '' as $$ select app.social_review(p_id, p_approve, p_note) $$;
revoke execute on function public.social_save(uuid, text, uuid, text, text, text[], text, text[], timestamptz), public.social_delete(uuid), public.social_mark_posted(uuid, text, boolean),
  public.social_submit(uuid), public.social_review(uuid, boolean, text) from public, anon;
grant execute on function public.social_save(uuid, text, uuid, text, text, text[], text, text[], timestamptz), public.social_delete(uuid), public.social_mark_posted(uuid, text, boolean),
  public.social_submit(uuid), public.social_review(uuid, boolean, text) to authenticated;
