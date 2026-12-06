-- Gift cards and loyalty (module 'rewards').
-- Gift cards and loyalty rewards are ways to pay, not discounts: vendors are credited the full sale; the Market funds rewards.
-- Selling a gift card is not a sale (no tax, no vendor credit). It is money the Market holds until the card is used.
-- Loyalty members are found by phone number at the counter; the customer agrees to join.

insert into public.features (key, name, description, status) values
  ('rewards', 'Gift cards and loyalty', 'Sell and redeem Market gift cards, and a points program: customers earn points at checkout and get a reward.', 'admins');

alter table public.vm_sales drop constraint if exists vm_sales_method_check;
alter table public.vm_sales add constraint vm_sales_method_check check (method in ('cash','card','check','other','gift_card','reward','split'));
alter table public.vm_sales add column if not exists tenders jsonb, add column if not exists loyalty_member_id uuid;

alter table public.vm_settings
  add column if not exists loyalty_on boolean not null default false,
  add column if not exists loyalty_points_per_dollar numeric(6,2) not null default 1 check (loyalty_points_per_dollar between 0 and 100),
  add column if not exists loyalty_reward_points integer not null default 100 check (loyalty_reward_points between 1 and 100000),
  add column if not exists loyalty_reward_cents integer not null default 500 check (loyalty_reward_cents between 1 and 100000);

create table public.vm_gift_cards (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets(id) on delete cascade,
  code text not null unique,
  initial_cents integer not null check (initial_cents > 0),
  balance_cents integer not null check (balance_cents >= 0),
  status text not null default 'active' check (status in ('active','void')),
  purchaser_name text check (char_length(purchaser_name) <= 80),
  note text check (char_length(note) <= 200),
  issued_at timestamptz not null default now(),
  issued_by uuid references auth.users(id),
  voided_at timestamptz, void_reason text check (char_length(void_reason) <= 300)
);
create table public.vm_gift_card_txns (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.vm_gift_cards(id) on delete cascade,
  market_id uuid not null references public.markets(id) on delete cascade,
  kind text not null check (kind in ('issue','reload','redeem','refund','void','adjust')),
  amount_cents integer not null,
  method text,
  sale_id uuid references public.vm_sales(id),
  at timestamptz not null default now(),
  by_user uuid references auth.users(id),
  note text check (char_length(note) <= 300)
);
create table public.vm_loyalty_members (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets(id) on delete cascade,
  phone text not null check (phone ~ '^[0-9]{10}$'),
  name text not null check (char_length(name) between 1 and 80),
  email text check (char_length(email) <= 120),
  points integer not null default 0 check (points >= 0),
  joined_at timestamptz not null default now(),
  enrolled_by uuid references auth.users(id),
  unique (market_id, phone)
);
create table public.vm_loyalty_txns (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.vm_loyalty_members(id) on delete cascade,
  market_id uuid not null references public.markets(id) on delete cascade,
  kind text not null check (kind in ('earn','redeem','adjust','reverse')),
  points integer not null,
  sale_id uuid references public.vm_sales(id),
  at timestamptz not null default now(),
  by_user uuid references auth.users(id),
  note text check (char_length(note) <= 300)
);
create index on public.vm_gift_cards (market_id, issued_at desc);
create index on public.vm_gift_card_txns (card_id, at);
create index on public.vm_gift_card_txns (sale_id);
create index on public.vm_loyalty_txns (member_id, at);
create index on public.vm_loyalty_txns (sale_id);

alter table public.vm_gift_cards enable row level security;
alter table public.vm_gift_card_txns enable row level security;
alter table public.vm_loyalty_members enable row level security;
alter table public.vm_loyalty_txns enable row level security;
revoke all on public.vm_gift_cards, public.vm_gift_card_txns, public.vm_loyalty_members, public.vm_loyalty_txns from anon;
grant select on public.vm_gift_cards, public.vm_gift_card_txns, public.vm_loyalty_members, public.vm_loyalty_txns to authenticated;
create policy "team: read gift cards" on public.vm_gift_cards for select to authenticated using (app.can(market_id, 'rewards', 'view'));
create policy "team: read gift card history" on public.vm_gift_card_txns for select to authenticated using (app.can(market_id, 'rewards', 'view'));
create policy "team: read members" on public.vm_loyalty_members for select to authenticated using (app.can(market_id, 'rewards', 'view'));
create policy "team: read points history" on public.vm_loyalty_txns for select to authenticated using (app.can(market_id, 'rewards', 'view'));

create or replace function app.phone10(p text) returns text language sql immutable set search_path = '' as $$
  select right(regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g'), 10)
$$;

-- ---------- gift cards ----------
create or replace function app.gift_card_issue(p_market_id uuid, p_amount_cents integer, p_method text, p_purchaser text, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_code text; v_id uuid;
begin
  if not app.can(p_market_id, 'rewards', 'edit') then raise exception 'You are not set up to sell gift cards here'; end if;
  if coalesce(p_amount_cents, 0) < 100 or p_amount_cents > 100000 then raise exception 'Gift cards are $1 to $1,000'; end if;
  if p_method not in ('cash','card','check','other') then raise exception 'Choose how they paid'; end if;
  loop
    v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 4) || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 4) || '-'
      || substr(replace(gen_random_uuid()::text, '-', ''), 1, 4) || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 4));
    exit when not exists (select 1 from public.vm_gift_cards where code = v_code);
  end loop;
  insert into public.vm_gift_cards (market_id, code, initial_cents, balance_cents, purchaser_name, note, issued_by)
    values (p_market_id, v_code, p_amount_cents, p_amount_cents, nullif(left(trim(p_purchaser), 80), ''), nullif(left(trim(p_note), 200), ''), auth.uid()) returning id into v_id;
  insert into public.vm_gift_card_txns (card_id, market_id, kind, amount_cents, method, by_user) values (v_id, p_market_id, 'issue', p_amount_cents, p_method, auth.uid());
  return jsonb_build_object('id', v_id, 'code', v_code, 'balance_cents', p_amount_cents);
end $$;

create or replace function app.gift_card_reload(p_market_id uuid, p_code text, p_amount_cents integer, p_method text) returns integer
language plpgsql security definer set search_path = '' as $$
declare c public.vm_gift_cards;
begin
  if not app.can(p_market_id, 'rewards', 'edit') then raise exception 'You are not set up to sell gift cards here'; end if;
  select * into c from public.vm_gift_cards where code = upper(trim(p_code)) and market_id = p_market_id for update;
  if not found or c.status <> 'active' then raise exception 'No active gift card with that number at this Market'; end if;
  if coalesce(p_amount_cents, 0) < 100 or c.balance_cents + p_amount_cents > 100000 then raise exception 'Reloads are $1 or more, up to a $1,000 balance'; end if;
  if p_method not in ('cash','card','check','other') then raise exception 'Choose how they paid'; end if;
  update public.vm_gift_cards set balance_cents = balance_cents + p_amount_cents where id = c.id;
  insert into public.vm_gift_card_txns (card_id, market_id, kind, amount_cents, method, by_user) values (c.id, p_market_id, 'reload', p_amount_cents, p_method, auth.uid());
  return c.balance_cents + p_amount_cents;
end $$;

create or replace function app.gift_card_void(p_card_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.vm_gift_cards;
begin
  select * into c from public.vm_gift_cards where id = p_card_id for update;
  if not found or not app.can(c.market_id, 'rewards', 'manage') then raise exception 'Gift card not found'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason'; end if;
  update public.vm_gift_cards set status = 'void', balance_cents = 0, voided_at = now(), void_reason = left(trim(p_reason), 300) where id = c.id;
  insert into public.vm_gift_card_txns (card_id, market_id, kind, amount_cents, by_user, note) values (c.id, c.market_id, 'void', -c.balance_cents, auth.uid(), left(trim(p_reason), 300));
end $$;

-- Anyone holding a card can check it.
create or replace function app.gift_card_balance(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('market', m.name, 'market_id', m.id, 'balance_cents', c.balance_cents, 'status', c.status)
  from public.vm_gift_cards c join public.markets m on m.id = c.market_id where c.code = upper(trim(p_code))
$$;

-- ---------- loyalty ----------
create or replace function app.loyalty_lookup(p_market_id uuid, p_phone text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', l.id, 'name', l.name, 'points', l.points, 'reward_points', s.loyalty_reward_points, 'reward_cents', s.loyalty_reward_cents,
    'reward_ready', l.points >= s.loyalty_reward_points)
  from public.vm_loyalty_members l join public.vm_settings s on s.market_id = l.market_id
  where l.market_id = p_market_id and l.phone = app.phone10(p_phone) and s.loyalty_on
    and (app.can(p_market_id, 'checkout', 'edit') or app.can(p_market_id, 'rewards', 'view')) and app.module_on('rewards', p_market_id)
$$;

create or replace function app.loyalty_enroll(p_market_id uuid, p_phone text, p_name text, p_email text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_phone text := app.phone10(p_phone);
begin
  if not app.module_on('rewards', p_market_id) or not (app.can(p_market_id, 'checkout', 'edit') or app.can(p_market_id, 'rewards', 'edit')) then raise exception 'You are not set up to enroll members here'; end if;
  if not coalesce((select loyalty_on from public.vm_settings where market_id = p_market_id), false) then raise exception 'This Market''s rewards program is off'; end if;
  if length(v_phone) <> 10 then raise exception 'Enter a 10-digit phone number'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter the customer''s name'; end if;
  insert into public.vm_loyalty_members (market_id, phone, name, email, enrolled_by) values (p_market_id, v_phone, left(trim(p_name), 80), nullif(left(lower(trim(p_email)), 120), ''), auth.uid())
    on conflict (market_id, phone) do nothing returning id into v_id;
  if v_id is null then raise exception 'That phone number is already a member'; end if;
  return v_id;
end $$;

create or replace function app.loyalty_adjust(p_member_id uuid, p_points integer, p_reason text) returns integer
language plpgsql security definer set search_path = '' as $$
declare l public.vm_loyalty_members;
begin
  select * into l from public.vm_loyalty_members where id = p_member_id for update;
  if not found or not app.can(l.market_id, 'rewards', 'manage') then raise exception 'Member not found'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason'; end if;
  if l.points + p_points < 0 then raise exception 'Points cannot go below zero'; end if;
  update public.vm_loyalty_members set points = points + p_points where id = l.id;
  insert into public.vm_loyalty_txns (member_id, market_id, kind, points, by_user, note) values (l.id, l.market_id, 'adjust', p_points, auth.uid(), left(trim(p_reason), 300));
  return l.points + p_points;
end $$;

create or replace function app.rewards_save_settings(p_market_id uuid, p_on boolean, p_per_dollar numeric, p_reward_points integer, p_reward_cents integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.can(p_market_id, 'rewards', 'manage') then raise exception 'You need Gift cards & loyalty: Manage'; end if;
  insert into public.vm_settings (market_id) values (p_market_id) on conflict do nothing;
  update public.vm_settings set loyalty_on = p_on, loyalty_points_per_dollar = p_per_dollar, loyalty_reward_points = p_reward_points, loyalty_reward_cents = p_reward_cents where market_id = p_market_id;
end $$;

-- ---------- checkout with gift cards, rewards and a loyalty member ----------
-- p_pay: {"gift_code": "...", "gift_cents": 1234 (optional, default as much as needed), "use_reward": true, "method": "cash", "tendered_cents": 2000}
create or replace function app.pos_checkout(p_market_id uuid, p_lines jsonb, p_pay jsonb, p_member_phone text, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_sale jsonb; v_id uuid; v_total int; v_sub int; v_left int; v_set public.vm_settings; mem public.vm_loyalty_members; c public.vm_gift_cards;
  v_tenders jsonb := '[]'; v_amt int; v_reward int := 0; v_method text; v_tendered int; v_change int; v_earn int := 0; v_rewards_on boolean;
begin
  if not app.can(p_market_id, 'checkout', 'edit') then raise exception 'You are not set up to ring sales for this Market'; end if;
  v_rewards_on := app.module_on('rewards', p_market_id);
  select * into v_set from public.vm_settings where market_id = p_market_id;
  if coalesce(trim(p_member_phone), '') <> '' then
    if not v_rewards_on or not coalesce(v_set.loyalty_on, false) then raise exception 'This Market''s rewards program is off'; end if;
    select * into mem from public.vm_loyalty_members where market_id = p_market_id and phone = app.phone10(p_member_phone) for update;
    if not found then raise exception 'No rewards member with that phone number'; end if;
  end if;
  v_sale := app.pos_complete_sale(p_market_id, p_lines, 'other', null, p_note);
  v_id := (v_sale ->> 'id')::uuid; v_total := (v_sale ->> 'total_cents')::int; v_sub := (v_sale ->> 'subtotal_cents')::int; v_left := v_total;

  if coalesce((p_pay ->> 'use_reward')::boolean, false) then
    if mem.id is null then raise exception 'Look up the rewards member first'; end if;
    if mem.points < v_set.loyalty_reward_points then raise exception '% has % points; the reward needs %', mem.name, mem.points, v_set.loyalty_reward_points; end if;
    v_reward := least(v_set.loyalty_reward_cents, v_left);
    update public.vm_loyalty_members set points = points - v_set.loyalty_reward_points where id = mem.id;
    insert into public.vm_loyalty_txns (member_id, market_id, kind, points, sale_id, by_user) values (mem.id, p_market_id, 'redeem', -v_set.loyalty_reward_points, v_id, auth.uid());
    v_tenders := v_tenders || jsonb_build_array(jsonb_build_object('kind', 'reward', 'cents', v_reward));
    v_left := v_left - v_reward;
  end if;

  if coalesce(trim(p_pay ->> 'gift_code'), '') <> '' and v_left > 0 then
    if not v_rewards_on then raise exception 'Gift cards are not on for this Market'; end if;
    select * into c from public.vm_gift_cards where code = upper(trim(p_pay ->> 'gift_code')) and market_id = p_market_id for update;
    if not found or c.status <> 'active' then raise exception 'No active gift card with that number at this Market'; end if;
    if c.balance_cents = 0 then raise exception 'That gift card is empty'; end if;
    v_amt := least(c.balance_cents, v_left, coalesce((p_pay ->> 'gift_cents')::int, v_left));
    if v_amt <= 0 then raise exception 'Enter how much to take from the gift card'; end if;
    update public.vm_gift_cards set balance_cents = balance_cents - v_amt where id = c.id;
    insert into public.vm_gift_card_txns (card_id, market_id, kind, amount_cents, sale_id, by_user) values (c.id, p_market_id, 'redeem', -v_amt, v_id, auth.uid());
    v_tenders := v_tenders || jsonb_build_array(jsonb_build_object('kind', 'gift_card', 'cents', v_amt, 'code_end', right(c.code, 4), 'balance_after', c.balance_cents - v_amt));
    v_left := v_left - v_amt;
  end if;

  if v_left > 0 then
    v_method := p_pay ->> 'method';
    if v_method not in ('cash','card','check','other') then raise exception 'Choose how they paid the rest'; end if;
    if v_method = 'cash' then
      v_tendered := coalesce((p_pay ->> 'tendered_cents')::int, 0);
      if v_tendered < v_left then raise exception 'Cash given is less than the $% still due', to_char(v_left / 100.0, 'FM999990.00'); end if;
      v_change := v_tendered - v_left;
    end if;
    v_tenders := v_tenders || jsonb_build_array(jsonb_build_object('kind', v_method, 'cents', v_left));
  end if;

  if mem.id is not null then
    v_earn := floor(greatest(v_sub - v_reward, 0) / 100.0 * v_set.loyalty_points_per_dollar);
    if v_earn > 0 then
      update public.vm_loyalty_members set points = points + v_earn where id = mem.id;
      insert into public.vm_loyalty_txns (member_id, market_id, kind, points, sale_id, by_user) values (mem.id, p_market_id, 'earn', v_earn, v_id, auth.uid());
    end if;
  end if;

  update public.vm_sales set tenders = v_tenders, loyalty_member_id = mem.id,
    method = case when jsonb_array_length(v_tenders) = 1 then v_tenders -> 0 ->> 'kind' when jsonb_array_length(v_tenders) = 0 then 'other' else 'split' end,
    tendered_cents = v_tendered, change_cents = v_change where id = v_id;
  return v_sale || jsonb_build_object('tenders', v_tenders, 'change_cents', v_change, 'points_earned', v_earn,
    'member', case when mem.id is null then null else jsonb_build_object('name', mem.name, 'points', (select points from public.vm_loyalty_members where id = mem.id)) end);
end $$;

-- Voiding a sale gives back gift card money and reverses points.
create or replace function app.rewards_reverse(p_sale_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare t record;
begin
  for t in select * from public.vm_gift_card_txns where sale_id = p_sale_id and kind = 'redeem' loop
    update public.vm_gift_cards set balance_cents = balance_cents - t.amount_cents, status = 'active' where id = t.card_id;
    insert into public.vm_gift_card_txns (card_id, market_id, kind, amount_cents, sale_id, by_user, note) values (t.card_id, t.market_id, 'refund', -t.amount_cents, p_sale_id, auth.uid(), 'Sale voided');
  end loop;
  for t in select * from public.vm_loyalty_txns where sale_id = p_sale_id and kind in ('earn','redeem') loop
    update public.vm_loyalty_members set points = greatest(points - t.points, 0) where id = t.member_id;
    insert into public.vm_loyalty_txns (member_id, market_id, kind, points, sale_id, by_user, note) values (t.member_id, t.market_id, 'reverse', -t.points, p_sale_id, auth.uid(), 'Sale voided');
  end loop;
end $$;

do $$
declare r record; def text;
begin
  for r in select * from (values
    ('pos_void_sale', $a$  update public.vm_sales set status = 'voided'$a$, $b$  perform app.rewards_reverse(s.id);
  update public.vm_sales set status = 'voided'$b$),
    ('my_market_access', $a$'holds','audits','staffing']$a$, $b$'holds','audits','staffing','rewards']$b$),
    ('owner_save_member', $a$'holds','audits','staffing')$a$, $b$'holds','audits','staffing','rewards')$b$)
  ) as t(fn, old, new) loop
    select pg_get_functiondef(p.oid) into def from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname = r.fn;
    if def is null or position(r.old in def) = 0 then raise exception 'Text not found in app.%: %', r.fn, left(r.old, 40); end if;
    execute replace(def, r.old, r.new);
  end loop;
end $$;

revoke execute on function app.phone10(text), app.gift_card_issue(uuid, integer, text, text, text), app.gift_card_reload(uuid, text, integer, text), app.gift_card_void(uuid, text),
  app.gift_card_balance(text), app.loyalty_lookup(uuid, text), app.loyalty_enroll(uuid, text, text, text), app.loyalty_adjust(uuid, integer, text),
  app.rewards_save_settings(uuid, boolean, numeric, integer, integer), app.pos_checkout(uuid, jsonb, jsonb, text, text), app.rewards_reverse(uuid) from public, anon;
grant execute on function app.phone10(text), app.gift_card_issue(uuid, integer, text, text, text), app.gift_card_reload(uuid, text, integer, text), app.gift_card_void(uuid, text),
  app.gift_card_balance(text), app.loyalty_lookup(uuid, text), app.loyalty_enroll(uuid, text, text, text), app.loyalty_adjust(uuid, integer, text),
  app.rewards_save_settings(uuid, boolean, numeric, integer, integer), app.pos_checkout(uuid, jsonb, jsonb, text, text) to authenticated;
grant execute on function app.gift_card_balance(text) to anon;

create function public.gift_card_issue(p_market_id uuid, p_amount_cents integer, p_method text, p_purchaser text default null, p_note text default null) returns jsonb
  language sql security invoker set search_path = '' as $$ select app.gift_card_issue(p_market_id, p_amount_cents, p_method, p_purchaser, p_note) $$;
create function public.gift_card_reload(p_market_id uuid, p_code text, p_amount_cents integer, p_method text) returns integer
  language sql security invoker set search_path = '' as $$ select app.gift_card_reload(p_market_id, p_code, p_amount_cents, p_method) $$;
create function public.gift_card_void(p_card_id uuid, p_reason text) returns void language sql security invoker set search_path = '' as $$ select app.gift_card_void(p_card_id, p_reason) $$;
create function public.gift_card_balance(p_code text) returns jsonb language sql security invoker set search_path = '' as $$ select app.gift_card_balance(p_code) $$;
create function public.loyalty_lookup(p_market_id uuid, p_phone text) returns jsonb language sql security invoker set search_path = '' as $$ select app.loyalty_lookup(p_market_id, p_phone) $$;
create function public.loyalty_enroll(p_market_id uuid, p_phone text, p_name text, p_email text default null) returns uuid
  language sql security invoker set search_path = '' as $$ select app.loyalty_enroll(p_market_id, p_phone, p_name, p_email) $$;
create function public.loyalty_adjust(p_member_id uuid, p_points integer, p_reason text) returns integer language sql security invoker set search_path = '' as $$ select app.loyalty_adjust(p_member_id, p_points, p_reason) $$;
create function public.rewards_save_settings(p_market_id uuid, p_on boolean, p_per_dollar numeric, p_reward_points integer, p_reward_cents integer) returns void
  language sql security invoker set search_path = '' as $$ select app.rewards_save_settings(p_market_id, p_on, p_per_dollar, p_reward_points, p_reward_cents) $$;
create function public.pos_checkout(p_market_id uuid, p_lines jsonb, p_pay jsonb, p_member_phone text default null, p_note text default null) returns jsonb
  language sql security invoker set search_path = '' as $$ select app.pos_checkout(p_market_id, p_lines, p_pay, p_member_phone, p_note) $$;
revoke execute on function public.gift_card_issue(uuid, integer, text, text, text), public.gift_card_reload(uuid, text, integer, text), public.gift_card_void(uuid, text),
  public.gift_card_balance(text), public.loyalty_lookup(uuid, text), public.loyalty_enroll(uuid, text, text, text), public.loyalty_adjust(uuid, integer, text),
  public.rewards_save_settings(uuid, boolean, numeric, integer, integer), public.pos_checkout(uuid, jsonb, jsonb, text, text) from public, anon;
grant execute on function public.gift_card_issue(uuid, integer, text, text, text), public.gift_card_reload(uuid, text, integer, text), public.gift_card_void(uuid, text),
  public.gift_card_balance(text), public.loyalty_lookup(uuid, text), public.loyalty_enroll(uuid, text, text, text), public.loyalty_adjust(uuid, integer, text),
  public.rewards_save_settings(uuid, boolean, numeric, integer, integer), public.pos_checkout(uuid, jsonb, jsonb, text, text) to authenticated;
grant execute on function public.gift_card_balance(text) to anon;
