-- Help desk: Market and Storefront owners open tickets; Travis and Jesse answer from Admin.
-- Promise: a reply within 1 business day (Mon-Fri, Central). due_by skips weekends.

create sequence app.ticket_seq start 1;

create table public.tickets (
  id uuid primary key default gen_random_uuid(),
  ticket_number text not null unique,
  account_type text not null check (account_type in ('market','storefront')),
  market_id uuid references public.markets(id) on delete set null,
  storefront_id uuid references public.storefronts(id) on delete set null,
  opened_by uuid references public.profiles(id) on delete set null,
  category text not null check (category in ('billing','account','listing','qr_games','ads','messages','booth_issue','other')),
  subject text not null check (char_length(subject) between 3 and 120),
  status text not null default 'open' check (status in ('open','waiting_on_owner','closed')),
  assigned_to uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  due_by timestamptz not null,
  first_response_at timestamptz,
  updated_at timestamptz not null default now(),
  closed_at timestamptz
);
create index on public.tickets (status, due_by);
create index on public.tickets (opened_by);

create table public.ticket_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  author_id uuid references public.profiles(id) on delete set null,
  from_admin boolean not null default false,
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index on public.ticket_messages (ticket_id, created_at);

alter table public.tickets enable row level security;
alter table public.ticket_messages enable row level security;

create or replace function app.can_see_ticket(p_ticket uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_admin() or exists (select 1 from public.tickets t where t.id = p_ticket and (
    t.opened_by = auth.uid() or app.owns_market(t.market_id) or app.owns_storefront(t.storefront_id)))
$$;
create policy "owner or admin reads tickets" on public.tickets for select to authenticated using ((select app.can_see_ticket(id)));
create policy "owner or admin reads ticket messages" on public.ticket_messages for select to authenticated using ((select app.can_see_ticket(ticket_id)));
grant select on public.tickets, public.ticket_messages to authenticated;

-- one business day from now, skipping Saturday and Sunday (Central time)
create or replace function app.one_business_day(p_from timestamptz) returns timestamptz
language plpgsql stable set search_path = '' as $$
declare t timestamp := p_from at time zone 'America/Chicago';
begin
  t := t + interval '1 day';
  while extract(isodow from t) in (6, 7) loop t := t + interval '1 day'; end loop;
  return t at time zone 'America/Chicago';
end $$;

create or replace function app.open_ticket(p_type text, p_id uuid, p_category text, p_subject text, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_no text; v_name text;
begin
  perform app.require_owner(p_type, p_id);
  if char_length(trim(coalesce(p_body, ''))) < 5 then raise exception 'Please describe what you need'; end if;
  if (select count(*) from public.tickets where opened_by = auth.uid() and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'You have opened several tickets in the last hour. Please add to an open ticket instead.';
  end if;
  v_no := 'TR-T-' || lpad(nextval('app.ticket_seq')::text, 5, '0');
  insert into public.tickets (ticket_number, account_type, market_id, storefront_id, opened_by, category, subject, due_by)
    values (v_no, p_type, case when p_type = 'market' then p_id end, case when p_type = 'storefront' then p_id end,
            auth.uid(), p_category, trim(p_subject), app.one_business_day(now()))
    returning id into v_id;
  insert into public.ticket_messages (ticket_id, author_id, body) values (v_id, auth.uid(), trim(p_body));
  v_name := case when p_type = 'market' then (select name from public.markets where id = p_id) else (select name from public.storefronts where id = p_id) end;
  insert into public.notifications (user_id, title, body)
    select id, 'New help desk ticket ' || v_no, v_name || ': ' || trim(p_subject) from public.profiles where is_admin;
  return jsonb_build_object('id', v_id, 'ticket_number', v_no);
end $$;

create or replace function app.reply_ticket(p_ticket uuid, p_body text, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tickets; v_admin boolean := app.is_admin(); v_owner uuid;
begin
  select * into t from public.tickets where id = p_ticket for update;
  if not found or not app.can_see_ticket(p_ticket) then raise exception 'Not allowed'; end if;
  if char_length(trim(coalesce(p_body, ''))) < 1 then raise exception 'Write a message'; end if;
  if not v_admin and t.status = 'closed' and t.closed_at < now() - interval '30 days' then
    raise exception 'This ticket was closed more than 30 days ago. Please open a new one.';
  end if;
  insert into public.ticket_messages (ticket_id, author_id, from_admin, body) values (p_ticket, auth.uid(), v_admin, trim(p_body));
  if v_admin then
    update public.tickets set first_response_at = coalesce(first_response_at, now()),
      status = coalesce(nullif(p_status, ''), 'waiting_on_owner'), assigned_to = coalesce(assigned_to, auth.uid()),
      closed_at = case when p_status = 'closed' then now() end, updated_at = now() where id = p_ticket;
    v_owner := coalesce(t.opened_by, (select owner_id from public.markets where id = t.market_id), (select owner_id from public.storefronts where id = t.storefront_id));
    if v_owner is not null then
      insert into public.notifications (user_id, title, body)
        values (v_owner, 'Reply on ticket ' || t.ticket_number, 'Treasure Route answered "' || t.subject || '". Open Help in your portal to read it.');
    end if;
  else
    -- an owner's reply reopens the ticket and restarts the 1-business-day clock
    update public.tickets set status = 'open', closed_at = null, due_by = app.one_business_day(now()), updated_at = now() where id = p_ticket;
    insert into public.notifications (user_id, title, body)
      select id, 'Owner replied on ' || t.ticket_number, t.subject from public.profiles where is_admin;
  end if;
end $$;

create or replace function app.admin_set_ticket(p_ticket uuid, p_status text, p_assign uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  if p_status is not null and p_status not in ('open','waiting_on_owner','closed') then raise exception 'Unknown status'; end if;
  update public.tickets set status = coalesce(p_status, status), assigned_to = coalesce(p_assign, assigned_to),
    closed_at = case when p_status = 'closed' then now() when p_status is not null then null else closed_at end, updated_at = now()
    where id = p_ticket;
end $$;

revoke all on function app.can_see_ticket(uuid), app.one_business_day(timestamptz), app.open_ticket(text, uuid, text, text, text),
  app.reply_ticket(uuid, text, text), app.admin_set_ticket(uuid, text, uuid) from public, anon, authenticated;
grant execute on function app.can_see_ticket(uuid), app.open_ticket(text, uuid, text, text, text), app.reply_ticket(uuid, text, text),
  app.admin_set_ticket(uuid, text, uuid) to authenticated;

create function public.open_ticket(p_type text, p_id uuid, p_category text, p_subject text, p_body text) returns jsonb
  language sql security invoker set search_path = '' as $$ select app.open_ticket(p_type, p_id, p_category, p_subject, p_body) $$;
create function public.reply_ticket(p_ticket uuid, p_body text, p_status text default null) returns void
  language sql security invoker set search_path = '' as $$ select app.reply_ticket(p_ticket, p_body, p_status) $$;
create function public.admin_set_ticket(p_ticket uuid, p_status text default null, p_assign uuid default null) returns void
  language sql security invoker set search_path = '' as $$ select app.admin_set_ticket(p_ticket, p_status, p_assign) $$;
revoke execute on function public.open_ticket(text, uuid, text, text, text), public.reply_ticket(uuid, text, text),
  public.admin_set_ticket(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.open_ticket(text, uuid, text, text, text), public.reply_ticket(uuid, text, text),
  public.admin_set_ticket(uuid, text, uuid) to authenticated;
