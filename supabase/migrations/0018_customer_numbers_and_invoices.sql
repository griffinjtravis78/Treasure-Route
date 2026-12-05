-- Customer numbers and invoices for Markets and Storefronts (the businesses that pay Treasure Route).
-- Every Market with an owner and every Storefront gets a customer number automatically, tied to the owner's email.
-- Approving a paid featured ad creates its invoice; marking either one paid marks the other.

create sequence app.customer_number_seq start 100001;
create sequence app.invoice_number_seq start 1;

create table public.billing_accounts (
  id uuid primary key default gen_random_uuid(),
  customer_number text not null unique,
  account_type text not null check (account_type in ('market','storefront')),
  market_id uuid unique references public.markets(id) on delete set null,
  storefront_id uuid unique references public.storefronts(id) on delete set null,
  owner_id uuid references public.profiles(id) on delete set null,
  name text not null,
  email text,
  created_at timestamptz not null default now()
);
create index on public.billing_accounts (owner_id);
create index on public.billing_accounts (lower(email));

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  invoice_number text not null unique,
  account_id uuid not null references public.billing_accounts(id) on delete restrict,
  issued_on date not null default current_date,
  due_on date not null default current_date + 14,
  status text not null default 'open' check (status in ('open','paid','void')),
  total_cents integer not null default 0 check (total_cents >= 0),
  notes text,
  ad_id uuid unique references public.ads(id) on delete set null,
  paid_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index on public.invoices (account_id, issued_on desc);

create table public.invoice_lines (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  position integer not null default 1,
  description text not null check (char_length(description) between 1 and 200),
  quantity integer not null default 1 check (quantity > 0),
  unit_cents integer not null check (unit_cents >= 0),
  amount_cents integer generated always as (quantity * unit_cents) stored
);
create index on public.invoice_lines (invoice_id);

alter table public.billing_accounts enable row level security;
alter table public.invoices enable row level security;
alter table public.invoice_lines enable row level security;

create or replace function app.owns_account(p_account_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.billing_accounts b where b.id = p_account_id and b.owner_id = auth.uid())
$$;
create policy "owner or admin reads account" on public.billing_accounts for select to authenticated
  using (owner_id = (select auth.uid()) or (select app.is_admin()));
create policy "owner or admin reads invoices" on public.invoices for select to authenticated
  using ((select app.owns_account(account_id)) or (select app.is_admin()));
create policy "owner or admin reads invoice lines" on public.invoice_lines for select to authenticated
  using (exists (select 1 from public.invoices i where i.id = invoice_id and ((select app.owns_account(i.account_id)) or (select app.is_admin()))));
grant select on public.billing_accounts, public.invoices, public.invoice_lines to authenticated;

-- ---------------------------------------------------------------- automatic customer numbers
create or replace function app.sync_billing_account(p_type text, p_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid; v_name text; v_email text; v_id uuid;
begin
  if p_type = 'market' then
    select m.owner_id, m.name, coalesce(p.email, m.email) into v_owner, v_name, v_email
      from public.markets m left join public.profiles p on p.id = m.owner_id where m.id = p_id;
  else
    select s.owner_id, s.name, coalesce(p.email, sp.email) into v_owner, v_name, v_email
      from public.storefronts s left join public.profiles p on p.id = s.owner_id
      left join public.storefront_private sp on sp.storefront_id = s.id where s.id = p_id;
  end if;
  if v_name is null then return null; end if;
  if p_type = 'market' and v_owner is null then return null; end if;  -- unclaimed Markets are not customers yet

  select id into v_id from public.billing_accounts
    where (p_type = 'market' and market_id = p_id) or (p_type = 'storefront' and storefront_id = p_id);
  if v_id is null then
    insert into public.billing_accounts (customer_number, account_type, market_id, storefront_id, owner_id, name, email)
      values ((case when p_type = 'market' then 'TRM-' else 'TRS-' end) || nextval('app.customer_number_seq'),
              p_type, case when p_type = 'market' then p_id end, case when p_type = 'storefront' then p_id end, v_owner, v_name, v_email)
      returning id into v_id;
  else
    update public.billing_accounts set owner_id = v_owner, name = v_name, email = v_email where id = v_id;
  end if;
  return v_id;
end $$;

create or replace function app.market_billing_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin perform app.sync_billing_account('market', new.id); return new; end $$;
create or replace function app.storefront_billing_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin perform app.sync_billing_account('storefront', new.id); return new; end $$;
create or replace function app.storefront_private_billing_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin perform app.sync_billing_account('storefront', new.storefront_id); return new; end $$;
create or replace function app.profile_email_billing_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin update public.billing_accounts set email = new.email where owner_id = new.id; return new; end $$;

create trigger markets_billing after insert or update of owner_id, name, email on public.markets
  for each row execute function app.market_billing_trg();
create trigger storefronts_billing after insert or update of owner_id, name on public.storefronts
  for each row execute function app.storefront_billing_trg();
create trigger storefront_private_billing after insert or update of email on public.storefront_private
  for each row execute function app.storefront_private_billing_trg();
create trigger profiles_billing_email after update of email on public.profiles
  for each row when (old.email is distinct from new.email) execute function app.profile_email_billing_trg();

-- existing Markets and Storefronts, oldest first
do $$ declare r record; begin
  for r in select 'market' t, id, created_at from public.markets where owner_id is not null
           union all select 'storefront', id, created_at from public.storefronts order by created_at loop
    perform app.sync_billing_account(r.t, r.id);
  end loop;
end $$;

-- ---------------------------------------------------------------- invoices
create or replace function app.next_invoice_number() returns text
language sql security definer set search_path = '' as $$
  select 'INV-' || to_char(now() at time zone 'America/Chicago', 'YYYY') || '-' || lpad(nextval('app.invoice_number_seq')::text, 5, '0')
$$;

create or replace function app.recalc_invoice(p_invoice_id uuid) returns void
language sql security definer set search_path = '' as $$
  update public.invoices set total_cents = coalesce((select sum(amount_cents) from public.invoice_lines where invoice_id = p_invoice_id), 0)
  where id = p_invoice_id
$$;

-- ads -> invoices
create or replace function app.ad_invoice_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_acct uuid; v_inv uuid; v_label text;
begin
  if new.owner_type not in ('market','storefront') then return new; end if;
  select id into v_inv from public.invoices where ad_id = new.id;

  if v_inv is null and new.status = 'approved' then
    v_acct := app.sync_billing_account(new.owner_type, case when new.owner_type = 'market' then new.market_id else new.storefront_id end);
    if v_acct is null then return new; end if;
    v_label := case new.plan when 'week' then '7 days' when 'month' then '30 days' when 'season' then '90 days' when 'comp' then '7 days, free welcome week' else new.plan end;
    insert into public.invoices (invoice_number, account_id, issued_on, due_on, status, ad_id, paid_at, notes)
      values (app.next_invoice_number(), v_acct, current_date, greatest(current_date, new.starts_on),
              case when new.paid or new.price_cents = 0 then 'paid' else 'open' end, new.id,
              case when new.paid or new.price_cents = 0 then now() end,
              case when new.price_cents = 0 then 'Welcome offer: first featured week free for new Markets.' end)
      returning id into v_inv;
    insert into public.invoice_lines (invoice_id, description, unit_cents)
      values (v_inv, 'Featured ad, ' || v_label || ' (' || to_char(new.starts_on, 'Mon FMDD') || ' to ' || to_char(new.ends_on, 'Mon FMDD, YYYY') || '): ' || new.headline, new.price_cents);
    perform app.recalc_invoice(v_inv);
  elsif v_inv is not null then
    if new.paid and not coalesce(old.paid, false) then
      update public.invoices set status = 'paid', paid_at = coalesce(paid_at, now()) where id = v_inv and status = 'open';
    elsif new.status = 'rejected' then
      update public.invoices set status = 'void' where id = v_inv and status = 'open';
    end if;
  end if;
  return new;
end $$;
create trigger ads_invoice after insert or update of status, paid on public.ads
  for each row execute function app.ad_invoice_trg();

-- invoices for ads already approved
do $$ declare r record; begin
  for r in select id from public.ads where status = 'approved' and owner_type in ('market','storefront') order by created_at loop
    update public.ads set status = status where id = r.id;
  end loop;
end $$;

-- admin: create a manual invoice (subscriptions, setup, anything else)
create or replace function app.admin_create_invoice(p_account_id uuid, p_lines jsonb, p_due_on date, p_notes text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_inv uuid; v_no text; l jsonb; i integer := 0;
begin
  perform app.require_admin();
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'Add at least one line'; end if;
  if not exists (select 1 from public.billing_accounts where id = p_account_id) then raise exception 'Customer not found'; end if;
  v_no := app.next_invoice_number();
  insert into public.invoices (invoice_number, account_id, due_on, notes, created_by)
    values (v_no, p_account_id, coalesce(p_due_on, current_date + 14), nullif(trim(p_notes), ''), auth.uid()) returning id into v_inv;
  for l in select * from jsonb_array_elements(p_lines) loop
    i := i + 1;
    if coalesce(trim(l->>'description'), '') = '' then raise exception 'Line % needs a description', i; end if;
    insert into public.invoice_lines (invoice_id, position, description, quantity, unit_cents)
      values (v_inv, i, trim(l->>'description'), greatest(1, coalesce((l->>'quantity')::int, 1)), round(coalesce((l->>'unit_cents')::numeric, 0))::int);
  end loop;
  perform app.recalc_invoice(v_inv);
  perform app.log('invoice_created', null, jsonb_build_object('invoice', v_no, 'account_id', p_account_id));
  return v_no;
end $$;

-- admin: mark an invoice paid or void (keeps its ad in step)
create or replace function app.admin_set_invoice_status(p_invoice_id uuid, p_status text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_ad uuid; v_no text;
begin
  perform app.require_admin();
  if p_status not in ('open','paid','void') then raise exception 'Unknown status'; end if;
  update public.invoices set status = p_status, paid_at = case when p_status = 'paid' then coalesce(paid_at, now()) else null end
    where id = p_invoice_id returning ad_id, invoice_number into v_ad, v_no;
  if v_no is null then raise exception 'Invoice not found'; end if;
  if v_ad is not null and p_status = 'paid' then update public.ads set paid = true where id = v_ad and not paid; end if;
  perform app.log('invoice_' || p_status, p_reason, jsonb_build_object('invoice', v_no));
end $$;

revoke all on function app.owns_account(uuid), app.sync_billing_account(text, uuid), app.market_billing_trg(), app.storefront_billing_trg(),
  app.storefront_private_billing_trg(), app.profile_email_billing_trg(), app.next_invoice_number(), app.recalc_invoice(uuid),
  app.ad_invoice_trg(), app.admin_create_invoice(uuid, jsonb, date, text), app.admin_set_invoice_status(uuid, text, text) from public, anon, authenticated;
grant execute on function app.owns_account(uuid), app.admin_create_invoice(uuid, jsonb, date, text), app.admin_set_invoice_status(uuid, text, text) to authenticated;

create function public.admin_create_invoice(p_account_id uuid, p_lines jsonb, p_due_on date default null, p_notes text default null) returns text
  language sql security invoker set search_path = '' as $$ select app.admin_create_invoice(p_account_id, p_lines, p_due_on, p_notes) $$;
create function public.admin_set_invoice_status(p_invoice_id uuid, p_status text, p_reason text default null) returns void
  language sql security invoker set search_path = '' as $$ select app.admin_set_invoice_status(p_invoice_id, p_status, p_reason) $$;
revoke execute on function public.admin_create_invoice(uuid, jsonb, date, text), public.admin_set_invoice_status(uuid, text, text) from public, anon, authenticated;
grant execute on function public.admin_create_invoice(uuid, jsonb, date, text), public.admin_set_invoice_status(uuid, text, text) to authenticated;
