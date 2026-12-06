-- Booth audits and markdown schedules (module 'audits').
-- Audits: a walk-through checklist per vendor booth, with follow-ups the vendor can see and answer.
-- Markdowns: items take an automatic discount at checkout after they have been on the floor a set number of days.
-- A vendor's items are marked down only if the vendor (or the Market, on the vendor's say-so) picks a schedule:
-- none (default), the Market's schedule, or the vendor's own.

insert into public.features (key, name, description, status) values
  ('audits', 'Booth audits and markdowns', 'Walk-through checklists for each booth with follow-ups, aging inventory, and automatic markdowns at checkout for vendors who opt in.', 'admins');

alter table public.vm_vendors add column if not exists markdown_mode text not null default 'none' check (markdown_mode in ('none','market','own'));

create table public.vm_markdown_rules (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets(id) on delete cascade,
  vendor_id uuid references public.vm_vendors(id) on delete cascade, -- null = the Market's schedule
  after_days integer not null check (after_days between 1 and 730),
  pct_off numeric(5,2) not null check (pct_off > 0 and pct_off <= 90),
  min_price_cents integer not null default 0 check (min_price_cents >= 0),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create unique index vm_markdown_rules_step on public.vm_markdown_rules (market_id, coalesce(vendor_id, '00000000-0000-0000-0000-000000000000'::uuid), after_days);

create or replace function app.vm_rule_same_market() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.vendor_id is not null and (select market_id from public.vm_vendors where id = new.vendor_id) is distinct from new.market_id then
    raise exception 'That vendor belongs to a different Market'; end if;
  return new;
end $$;
create trigger vm_markdown_rules_same_market before insert or update on public.vm_markdown_rules for each row execute function app.vm_rule_same_market();

create table public.vm_audits (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets(id) on delete cascade,
  vendor_id uuid not null references public.vm_vendors(id) on delete cascade,
  space_id uuid references public.vm_spaces(id) on delete set null,
  audited_at timestamptz not null default now(),
  audited_by uuid references auth.users(id) default auth.uid(),
  result text not null check (result in ('pass','attention','fail')),
  checks jsonb not null default '{}',
  notes text check (char_length(notes) <= 1000),
  follow_up_on date,
  vendor_response text check (char_length(vendor_response) <= 600),
  responded_at timestamptz,
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id),
  resolution text check (char_length(resolution) <= 500)
);
create index on public.vm_audits (market_id, audited_at desc);
create index on public.vm_audits (vendor_id, audited_at desc);
create trigger vm_audits_same_market before insert or update on public.vm_audits for each row execute function app.vm_same_market();

alter table public.vm_markdown_rules enable row level security;
alter table public.vm_audits enable row level security;
revoke all on public.vm_markdown_rules, public.vm_audits from anon;
grant select, insert, update, delete on public.vm_markdown_rules, public.vm_audits to authenticated;

create policy "team: read markdown rules" on public.vm_markdown_rules for select to authenticated using (app.can(market_id, 'audits', 'view'));
create policy "team: market schedule" on public.vm_markdown_rules for all to authenticated
  using (vendor_id is null and app.can(market_id, 'audits', 'manage')) with check (vendor_id is null and app.can(market_id, 'audits', 'manage'));
create policy "team: vendor schedules" on public.vm_markdown_rules for all to authenticated
  using (vendor_id is not null and app.can(market_id, 'audits', 'edit')) with check (vendor_id is not null and app.can(market_id, 'audits', 'edit'));
create policy "vendors read schedules" on public.vm_markdown_rules for select to authenticated
  using (app.module_on('audits', market_id) and (app.is_vendor_self(vendor_id)
    or (vendor_id is null and exists (select 1 from public.vm_vendors v join public.storefronts s on s.id = v.storefront_id where v.market_id = vm_markdown_rules.market_id and s.owner_id = auth.uid()))));
create policy "vendors set own schedule" on public.vm_markdown_rules for all to authenticated
  using (vendor_id is not null and app.module_on('audits', market_id) and app.is_vendor_self(vendor_id))
  with check (vendor_id is not null and app.module_on('audits', market_id) and app.is_vendor_self(vendor_id));

create policy "team: read audits" on public.vm_audits for select to authenticated using (app.can(market_id, 'audits', 'view'));
create policy "team: record audits" on public.vm_audits for insert to authenticated with check (app.can(market_id, 'audits', 'edit'));
create policy "team: update audits" on public.vm_audits for update to authenticated using (app.can(market_id, 'audits', 'edit')) with check (app.can(market_id, 'audits', 'edit'));
create policy "team: delete audits" on public.vm_audits for delete to authenticated using (app.can(market_id, 'audits', 'manage'));
create policy "vendors read own audits" on public.vm_audits for select to authenticated using (app.module_on('audits', market_id) and app.is_vendor_self(vendor_id));

-- Audit staff need to see vendors, spaces and items to walk the floor.
drop policy "team: read vendors" on public.vm_vendors;
create policy "team: read vendors" on public.vm_vendors for select to authenticated
  using (app.can(market_id, 'vendor_mgmt', 'view') or app.can(market_id, 'inventory', 'view') or app.can(market_id, 'audits', 'view'));
drop policy "team: read spaces" on public.vm_spaces;
create policy "team: read spaces" on public.vm_spaces for select to authenticated
  using (app.can(market_id, 'vendor_mgmt', 'view') or app.can(market_id, 'floor_plan', 'view') or app.can(market_id, 'audits', 'view'));
drop policy "team: read items" on public.vm_items;
create policy "team: read items" on public.vm_items for select to authenticated
  using (app.can(market_id, 'inventory', 'view') or app.can(market_id, 'checkout', 'edit') or app.can(market_id, 'holds', 'edit') or app.can(market_id, 'audits', 'view'));

-- The markdown an item gets today: the biggest step it has reached on its vendor's chosen schedule.
create or replace function app.item_markdown_pct(p_item_id uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select max(r.pct_off) from public.vm_items i join public.vm_vendors v on v.id = i.vendor_id
    join public.vm_markdown_rules r on r.market_id = i.market_id
      and ((v.markdown_mode = 'own' and r.vendor_id = v.id) or (v.markdown_mode = 'market' and r.vendor_id is null))
    where i.id = p_item_id and i.status = 'available' and app.module_on('audits', i.market_id)
      and i.price_cents >= r.min_price_cents
      and (now() at time zone 'America/Chicago')::date - (i.created_at at time zone 'America/Chicago')::date >= r.after_days), 0)
$$;
create or replace function app.item_price_now(p_item_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('pct_off', app.item_markdown_pct(i.id), 'discount_cents', round(i.price_cents * app.item_markdown_pct(i.id) / 100.0)::int)
  from public.vm_items i
  where i.id = p_item_id and (app.can(i.market_id, 'checkout', 'edit') or app.can(i.market_id, 'holds', 'edit') or app.can(i.market_id, 'audits', 'view') or app.is_vendor_self(i.vendor_id))
$$;

-- Vendors choose their schedule; Market staff with Audits: Edit can set it for a vendor who asked them to.
create or replace function app.set_markdown_mode(p_vendor_id uuid, p_mode text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.vm_vendors;
begin
  select * into v from public.vm_vendors where id = p_vendor_id;
  if not found or not (app.can(v.market_id, 'audits', 'edit') or (app.module_on('audits', v.market_id) and app.is_vendor_self(v.id))) then raise exception 'Vendor not found'; end if;
  if p_mode not in ('none','market','own') then raise exception 'Choose none, the Market schedule or your own'; end if;
  update public.vm_vendors set markdown_mode = p_mode where id = v.id;
  perform app.log('markdown_mode', null, jsonb_build_object('market_id', v.market_id, 'vendor_id', v.id, 'mode', p_mode, 'by_vendor', app.is_vendor_self(v.id)));
end $$;

create or replace function app.vendor_respond_audit(p_audit_id uuid, p_text text) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.vm_audits;
begin
  select * into a from public.vm_audits where id = p_audit_id;
  if not found or not (app.module_on('audits', a.market_id) and app.is_vendor_self(a.vendor_id)) then raise exception 'Audit not found'; end if;
  if coalesce(trim(p_text), '') = '' then raise exception 'Write a reply'; end if;
  update public.vm_audits set vendor_response = left(trim(p_text), 600), responded_at = now() where id = a.id;
end $$;

-- Checkout and holds apply the markdown automatically. A finished hold keeps the price it was held at.
do $$
declare r record; def text;
begin
  for r in select * from (values
    ('pos_complete_sale', $a$v_unit := it.price_cents; v_vendor := it.vendor_id;$a$,
      $b$v_unit := it.price_cents; v_vendor := it.vendor_id;
      if not coalesce((l->>'no_markdown')::boolean, false) then
        v_disc := greatest(v_disc, round(v_unit * v_qty * app.item_markdown_pct(it.id) / 100.0)::int);
      end if;$b$),
    ('hold_create', $a$values (v_hold, p_market_id, it.id, it.vendor_id, it.sku || ' ' || it.title, v_qty, it.price_cents, it.taxable);
    v_sub := v_sub + it.price_cents * v_qty;
    if it.taxable then v_taxable := v_taxable + it.price_cents * v_qty; end if;$a$,
      $b$values (v_hold, p_market_id, it.id, it.vendor_id, it.sku || ' ' || it.title, v_qty, it.price_cents - round(it.price_cents * app.item_markdown_pct(it.id) / 100.0)::int, it.taxable);
    v_sub := v_sub + (it.price_cents - round(it.price_cents * app.item_markdown_pct(it.id) / 100.0)::int) * v_qty;
    if it.taxable then v_taxable := v_taxable + (it.price_cents - round(it.price_cents * app.item_markdown_pct(it.id) / 100.0)::int) * v_qty; end if;$b$),
    ('hold_complete', $a$select jsonb_agg(jsonb_build_object('item_id', item_id, 'qty', qty)) into v_lines$a$,
      $b$select jsonb_agg(jsonb_build_object('item_id', hi.item_id, 'qty', hi.qty, 'no_markdown', true,
        'discount_cents', greatest((select i.price_cents from public.vm_items i where i.id = hi.item_id) - hi.unit_cents, 0) * hi.qty)) into v_lines$b$),
    ('hold_complete', $a$from public.vm_hold_items where hold_id = h.id;$a$, $b$from public.vm_hold_items hi where hi.hold_id = h.id;$b$),
    ('my_market_access', $a$'checkout','floor_plan','holds']$a$, $b$'checkout','floor_plan','holds','audits']$b$),
    ('owner_save_member', $a$'checkout','floor_plan','holds')$a$, $b$'checkout','floor_plan','holds','audits')$b$)
  ) as t(fn, old, new) loop
    select pg_get_functiondef(p.oid) into def from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname = r.fn;
    if def is null or position(r.old in def) = 0 then raise exception 'Text not found in app.%: %', r.fn, left(r.old, 40); end if;
    execute replace(def, r.old, r.new);
  end loop;
end $$;

revoke execute on function app.vm_rule_same_market(), app.item_markdown_pct(uuid), app.item_price_now(uuid), app.set_markdown_mode(uuid, text), app.vendor_respond_audit(uuid, text) from public, anon;
grant execute on function app.item_markdown_pct(uuid), app.item_price_now(uuid), app.set_markdown_mode(uuid, text), app.vendor_respond_audit(uuid, text) to authenticated;
create function public.item_price_now(p_item_id uuid) returns jsonb language sql security invoker set search_path = '' as $$ select app.item_price_now(p_item_id) $$;
create function public.set_markdown_mode(p_vendor_id uuid, p_mode text) returns void language sql security invoker set search_path = '' as $$ select app.set_markdown_mode(p_vendor_id, p_mode) $$;
create function public.vendor_respond_audit(p_audit_id uuid, p_text text) returns void language sql security invoker set search_path = '' as $$ select app.vendor_respond_audit(p_audit_id, p_text) $$;
revoke execute on function public.item_price_now(uuid), public.set_markdown_mode(uuid, text), public.vendor_respond_audit(uuid, text) from public, anon;
grant execute on function public.item_price_now(uuid), public.set_markdown_mode(uuid, text), public.vendor_respond_audit(uuid, text) to authenticated;
