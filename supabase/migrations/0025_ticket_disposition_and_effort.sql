-- Help desk: priority, a required disposition when a ticket closes, an admin-only work log
-- (minutes spent and internal notes), and a report for the admin dashboard.

alter table public.tickets
  add column if not exists priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  add column if not exists disposition text check (disposition in (
    'resolved','question_answered','account_fixed','billing_adjusted','refund_issued','bug_reported',
    'feature_request','referred','duplicate','no_response','declined')),
  add column if not exists resolution_note text check (char_length(resolution_note) <= 1000);

-- a closed ticket must say how it ended; reopening clears it so the next close records a fresh outcome
create or replace function app.ticket_disposition_trg() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'closed' and new.disposition is null then
    raise exception 'Choose a disposition before closing the ticket';
  end if;
  if new.status <> 'closed' and old.status = 'closed' then
    new.disposition := null; new.resolution_note := null;
  end if;
  return new;
end $$;
create trigger tickets_disposition before update on public.tickets
  for each row execute function app.ticket_disposition_trg();

create table public.ticket_work (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  admin_id uuid references public.profiles(id) on delete set null,
  kind text not null default 'work' check (kind in ('work','note')),
  minutes integer not null default 0 check (minutes between 0 and 1440),
  note text check (char_length(note) <= 2000),
  created_at timestamptz not null default now()
);
create index on public.ticket_work (ticket_id);
create index on public.ticket_work (admin_id, created_at);
alter table public.ticket_work enable row level security;
create policy "admins read work log" on public.ticket_work for select to authenticated using ((select app.is_admin()));
grant select on public.ticket_work to authenticated;

-- owners must not see priority, disposition notes or effort: keep them off the owner's ticket read
revoke select on public.tickets from authenticated;
grant select (id, ticket_number, account_type, market_id, storefront_id, opened_by, category, subject, status,
  created_at, due_by, first_response_at, updated_at, closed_at) on public.tickets to authenticated;

create or replace function app.admin_log_work(p_ticket uuid, p_minutes integer, p_note text, p_kind text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  if not exists (select 1 from public.tickets where id = p_ticket) then raise exception 'Ticket not found'; end if;
  if coalesce(p_minutes, 0) = 0 and coalesce(trim(p_note), '') = '' then raise exception 'Add minutes or a note'; end if;
  insert into public.ticket_work (ticket_id, admin_id, kind, minutes, note)
    values (p_ticket, auth.uid(), coalesce(nullif(p_kind, ''), 'work'), coalesce(p_minutes, 0), nullif(trim(p_note), ''));
  update public.tickets set updated_at = now(), assigned_to = coalesce(assigned_to, auth.uid()) where id = p_ticket;
end $$;

drop function if exists public.admin_set_ticket(uuid, text, uuid);
drop function if exists app.admin_set_ticket(uuid, text, uuid);
create or replace function app.admin_set_ticket(p_ticket uuid, p_status text, p_assign uuid, p_priority text, p_disposition text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  if p_status is not null and p_status not in ('open','waiting_on_owner','closed') then raise exception 'Unknown status'; end if;
  update public.tickets set
    disposition = case when p_status = 'closed' then coalesce(p_disposition, disposition) else disposition end,
    resolution_note = case when p_status = 'closed' then coalesce(nullif(trim(p_note), ''), resolution_note) else resolution_note end,
    status = coalesce(p_status, status),
    assigned_to = coalesce(p_assign, assigned_to),
    priority = coalesce(p_priority, priority),
    closed_at = case when p_status = 'closed' then now() when p_status is not null then null else closed_at end,
    updated_at = now()
  where id = p_ticket;
  if p_status = 'closed' then
    perform app.log('ticket_closed', p_disposition, jsonb_build_object('ticket', (select ticket_number from public.tickets where id = p_ticket)));
  end if;
end $$;

-- admin view of one ticket: the private fields plus total minutes
create or replace function app.admin_ticket_meta(p_ticket uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_admin();
  return (select jsonb_build_object('priority', t.priority, 'disposition', t.disposition, 'resolution_note', t.resolution_note,
            'assigned_to', t.assigned_to, 'minutes', coalesce((select sum(minutes) from public.ticket_work w where w.ticket_id = t.id), 0))
          from public.tickets t where t.id = p_ticket);
end $$;

-- admin list: private fields for every ticket
create or replace function app.admin_ticket_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'priority', t.priority, 'disposition', t.disposition, 'assigned_to', t.assigned_to,
            'minutes', coalesce((select sum(minutes) from public.ticket_work w where w.ticket_id = t.id), 0))) from public.tickets t), '[]'::jsonb);
end $$;

-- dashboard report for a date range (tickets opened in the range; effort logged in the range)
create or replace function app.admin_helpdesk_report(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare t0 timestamptz := p_from::timestamptz; t1 timestamptz := (p_to + 1)::timestamptz;
begin
  perform app.require_admin();
  return jsonb_build_object(
    'opened', (select count(*) from public.tickets where created_at >= t0 and created_at < t1),
    'closed', (select count(*) from public.tickets where closed_at >= t0 and closed_at < t1),
    'open_now', (select count(*) from public.tickets where status <> 'closed'),
    'overdue_now', (select count(*) from public.tickets where status = 'open' and due_by < now()),
    'avg_first_response_hours', (select round(avg(extract(epoch from first_response_at - created_at)) / 3600, 1) from public.tickets
        where created_at >= t0 and created_at < t1 and first_response_at is not null),
    'avg_hours_to_close', (select round(avg(extract(epoch from closed_at - created_at)) / 3600, 1) from public.tickets
        where closed_at >= t0 and closed_at < t1),
    'on_time_pct', (select round(100.0 * count(*) filter (where first_response_at <= due_by) / nullif(count(*), 0)) from public.tickets
        where created_at >= t0 and created_at < t1 and first_response_at is not null),
    'minutes_logged', (select coalesce(sum(minutes), 0) from public.ticket_work where created_at >= t0 and created_at < t1),
    'by_disposition', coalesce((select jsonb_object_agg(disposition, n) from (select disposition, count(*) n from public.tickets
        where closed_at >= t0 and closed_at < t1 and disposition is not null group by 1) x), '{}'::jsonb),
    'by_category', coalesce((select jsonb_object_agg(category, n) from (select category, count(*) n from public.tickets
        where created_at >= t0 and created_at < t1 group by 1) x), '{}'::jsonb),
    'by_type', coalesce((select jsonb_object_agg(account_type, n) from (select account_type, count(*) n from public.tickets
        where created_at >= t0 and created_at < t1 group by 1) x), '{}'::jsonb),
    'by_priority', coalesce((select jsonb_object_agg(priority, n) from (select priority, count(*) n from public.tickets
        where created_at >= t0 and created_at < t1 group by 1) x), '{}'::jsonb),
    'by_admin', coalesce((select jsonb_agg(jsonb_build_object('name', coalesce(p.first_name, p.email), 'minutes', x.m, 'entries', x.e,
          'closed', (select count(*) from public.tickets tt where tt.assigned_to = x.admin_id and tt.closed_at >= t0 and tt.closed_at < t1)) order by x.m desc)
        from (select admin_id, sum(minutes) m, count(*) e from public.ticket_work where created_at >= t0 and created_at < t1 group by 1) x
        left join public.profiles p on p.id = x.admin_id), '[]'::jsonb));
end $$;

revoke all on function app.ticket_disposition_trg(), app.admin_log_work(uuid, integer, text, text),
  app.admin_set_ticket(uuid, text, uuid, text, text, text), app.admin_ticket_meta(uuid), app.admin_ticket_list(),
  app.admin_helpdesk_report(date, date) from public, anon, authenticated;
grant execute on function app.admin_log_work(uuid, integer, text, text), app.admin_set_ticket(uuid, text, uuid, text, text, text),
  app.admin_ticket_meta(uuid), app.admin_ticket_list(), app.admin_helpdesk_report(date, date) to authenticated;

create function public.admin_log_work(p_ticket uuid, p_minutes integer, p_note text default null, p_kind text default 'work') returns void
  language sql security invoker set search_path = '' as $$ select app.admin_log_work(p_ticket, p_minutes, p_note, p_kind) $$;
create function public.admin_set_ticket(p_ticket uuid, p_status text default null, p_assign uuid default null, p_priority text default null,
  p_disposition text default null, p_note text default null) returns void
  language sql security invoker set search_path = '' as $$ select app.admin_set_ticket(p_ticket, p_status, p_assign, p_priority, p_disposition, p_note) $$;
create function public.admin_ticket_meta(p_ticket uuid) returns jsonb language sql security invoker set search_path = '' as $$ select app.admin_ticket_meta(p_ticket) $$;
create function public.admin_ticket_list() returns jsonb language sql security invoker set search_path = '' as $$ select app.admin_ticket_list() $$;
create function public.admin_helpdesk_report(p_from date, p_to date) returns jsonb language sql security invoker set search_path = '' as $$ select app.admin_helpdesk_report(p_from, p_to) $$;
revoke execute on function public.admin_log_work(uuid, integer, text, text), public.admin_set_ticket(uuid, text, uuid, text, text, text),
  public.admin_ticket_meta(uuid), public.admin_ticket_list(), public.admin_helpdesk_report(date, date) from public, anon, authenticated;
grant execute on function public.admin_log_work(uuid, integer, text, text), public.admin_set_ticket(uuid, text, uuid, text, text, text),
  public.admin_ticket_meta(uuid), public.admin_ticket_list(), public.admin_helpdesk_report(date, date) to authenticated;
