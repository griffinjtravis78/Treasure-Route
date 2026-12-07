-- Accounting export: balanced daily journal entries for any date range, built from every money module.
-- Each entry balances (debits = credits). Account keys map to the Market's own chart of accounts names (acct_map).
-- Owners, admins, and team members with Checkout: Manage or Vendor management: Manage can export.

alter table public.vm_settings add column if not exists acct_map jsonb not null default '{}'::jsonb;

create or replace function app.acct_tender(p_kind text) returns text language sql immutable set search_path = '' as $$
  select case p_kind when 'cash' then 'cash' when 'card' then 'card' when 'check' then 'check' when 'gift_card' then 'gift_liab'
    when 'reward' then 'rewards_exp' when 'transfer' then 'bank' when 'refund' then 'cash' else 'other_tender' end
$$;

create or replace function app.can_export_books(p_market_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_admin() or app.owns_market(p_market_id) or app.can(p_market_id, 'checkout', 'manage') or app.can(p_market_id, 'vendor_mgmt', 'manage')
$$;

create or replace function app.accounting_journal(p_market_id uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if not app.can_export_books(p_market_id) then raise exception 'You need Checkout or Vendor management: Manage to export the books'; end if;
  if p_to < p_from then raise exception 'The end date is before the start date'; end if;
  if p_to - p_from > 400 then raise exception 'Export up to about a year at a time'; end if;

  with
  hold_sales as (select sale_id from public.vm_holds where market_id = p_market_id and sale_id is not null),
  sales as (
    select s.*, (s.sold_at at time zone 'America/Chicago')::date as dy, (s.id in (select sale_id from hold_sales)) as from_hold
    from public.vm_sales s where s.market_id = p_market_id and s.status = 'completed'
      and (s.sold_at at time zone 'America/Chicago')::date between p_from and p_to),
  rows as (
    -- A. Checkout sales: what came in (or deposits used, for finished holds) ...
    select dy, 'Checkout sales' entry, case when from_hold then 'cust_deposits' else app.acct_tender(t ->> 'kind') end acct, (t ->> 'cents')::int amt
      from sales s, jsonb_array_elements(coalesce(s.tenders, jsonb_build_array(jsonb_build_object('kind', s.method, 'cents', s.total_cents)))) t
    union all -- ... sales tax collected
    select dy, 'Checkout sales', 'sales_tax', -tax_cents from sales where tax_cents <> 0
    union all -- ... vendors' share (held until settlement) and the Market's own sales
    select s.dy, 'Checkout sales', case when l.vendor_id is not null and not coalesce(v.is_house, false) then 'unsettled_vendor' else 'market_sales' end, -l.line_cents
      from sales s join public.vm_sale_lines l on l.sale_id = s.id left join public.vm_vendors v on v.id = l.vendor_id
    union all -- H. cost of the Market's own stock sold
    select s.dy, 'Cost of Market stock sold', 'cogs', i.cost_cents * l.qty
      from sales s join public.vm_sale_lines l on l.sale_id = s.id join public.vm_items i on i.id = l.item_id join public.vm_vendors v on v.id = l.vendor_id
      where v.is_house and i.cost_cents is not null
    union all
    select s.dy, 'Cost of Market stock sold', 'inventory', -(i.cost_cents * l.qty)
      from sales s join public.vm_sale_lines l on l.sale_id = s.id join public.vm_items i on i.id = l.item_id join public.vm_vendors v on v.id = l.vendor_id
      where v.is_house and i.cost_cents is not null
    union all -- B. Settlements: commission earned, the rest owed to vendors
    select period_to, 'Vendor settlement', 'unsettled_vendor', gross_cents from public.vm_settlements where market_id = p_market_id and period_to between p_from and p_to
    union all select period_to, 'Vendor settlement', 'commission', -commission_cents from public.vm_settlements where market_id = p_market_id and period_to between p_from and p_to
    union all select period_to, 'Vendor settlement', 'vendor_accounts', -net_cents from public.vm_settlements where market_id = p_market_id and period_to between p_from and p_to
    union all -- C. Vendor accounts (rent, fees, utilities, payments, payouts, credits, opening balances)
    select entry_on, 'Vendor accounts',
      case when import_id is not null then 'opening_equity'
           when kind = 'rent' then 'rent_income' when kind in ('late_fee','other_charge') then 'fees_income' when kind = 'utility' then 'utility_income'
           when kind = 'credit' then 'vendor_credits' when kind in ('payment','payout') then app.acct_tender(coalesce(method, 'cash')) end,
      case when kind in ('rent','late_fee','other_charge','utility','payout') then -amount_cents else amount_cents end
      from public.vm_ledger where market_id = p_market_id and kind <> 'sales_credit' and entry_on between p_from and p_to
    union all
    select entry_on, 'Vendor accounts', 'vendor_accounts',
      case when kind in ('rent','late_fee','other_charge','utility','payout') then amount_cents else -amount_cents end
      from public.vm_ledger where market_id = p_market_id and kind <> 'sales_credit' and entry_on between p_from and p_to
    union all -- D. Gift cards sold or topped up, and balances voided
    select (t.at at time zone 'America/Chicago')::date, 'Gift cards', case when t.kind = 'void' then 'gift_liab' else app.acct_tender(t.method) end,
      case when t.kind = 'void' then -t.amount_cents else t.amount_cents end
      from public.vm_gift_card_txns t where t.market_id = p_market_id and t.kind in ('issue','reload','void') and t.amount_cents <> 0
        and (t.at at time zone 'America/Chicago')::date between p_from and p_to
    union all
    select (t.at at time zone 'America/Chicago')::date, 'Gift cards', case when t.kind = 'void' then 'gift_breakage' else 'gift_liab' end,
      case when t.kind = 'void' then t.amount_cents else -t.amount_cents end
      from public.vm_gift_card_txns t where t.market_id = p_market_id and t.kind in ('issue','reload','void') and t.amount_cents <> 0
        and (t.at at time zone 'America/Chicago')::date between p_from and p_to
    union all -- E. Hold and layaway deposits, refunds, and deposits kept on cancel
    select (p.paid_at at time zone 'America/Chicago')::date, 'Holds and layaway', app.acct_tender(p.method), p.amount_cents
      from public.vm_hold_payments p where p.market_id = p_market_id and (p.paid_at at time zone 'America/Chicago')::date between p_from and p_to
    union all
    select (p.paid_at at time zone 'America/Chicago')::date, 'Holds and layaway', 'cust_deposits', -p.amount_cents
      from public.vm_hold_payments p where p.market_id = p_market_id and (p.paid_at at time zone 'America/Chicago')::date between p_from and p_to
    union all
    select (h.closed_at at time zone 'America/Chicago')::date, 'Holds and layaway', x.acct, x.amt
      from public.vm_holds h cross join lateral (select coalesce(sum(amount_cents), 0)::int kept from public.vm_hold_payments where hold_id = h.id) k
      cross join lateral (values ('cust_deposits', k.kept), ('forfeit_income', -k.kept)) x(acct, amt)
      where h.market_id = p_market_id and h.status = 'canceled' and k.kept > 0 and (h.closed_at at time zone 'America/Chicago')::date between p_from and p_to
    union all -- F. Gate and snack bar
    select (q.sold_at at time zone 'America/Chicago')::date, case when q.register = 'gate' then 'Gate' else 'Snack bar' end, app.acct_tender(q.method), q.total_cents
      from public.vm_quick_sales q where q.market_id = p_market_id and q.status = 'completed' and (q.sold_at at time zone 'America/Chicago')::date between p_from and p_to
    union all
    select (q.sold_at at time zone 'America/Chicago')::date, case when q.register = 'gate' then 'Gate' else 'Snack bar' end,
      case when q.register = 'gate' then 'gate_rev' else 'snack_rev' end, -q.subtotal_cents
      from public.vm_quick_sales q where q.market_id = p_market_id and q.status = 'completed' and (q.sold_at at time zone 'America/Chicago')::date between p_from and p_to
    union all
    select (q.sold_at at time zone 'America/Chicago')::date, case when q.register = 'gate' then 'Gate' else 'Snack bar' end, 'sales_tax', -q.tax_cents
      from public.vm_quick_sales q where q.market_id = p_market_id and q.status = 'completed' and q.tax_cents <> 0 and (q.sold_at at time zone 'America/Chicago')::date between p_from and p_to
    union all -- G. Items the Market bought outright from sellers
    select (p.paid_at at time zone 'America/Chicago')::date, 'Bought from sellers', 'inventory', p.amount_cents
      from public.vm_intake_payments p where p.market_id = p_market_id and (p.paid_at at time zone 'America/Chicago')::date between p_from and p_to
    union all
    select (p.paid_at at time zone 'America/Chicago')::date, 'Bought from sellers', app.acct_tender(p.method), -p.amount_cents
      from public.vm_intake_payments p where p.market_id = p_market_id and (p.paid_at at time zone 'America/Chicago')::date between p_from and p_to
  ),
  summed as (select dy, entry, acct, sum(amt)::bigint amt from rows where acct is not null group by dy, entry, acct having sum(amt) <> 0),
  entries as (
    select dy, entry, jsonb_agg(jsonb_build_object('account', acct, 'debit', greatest(amt, 0), 'credit', greatest(-amt, 0)) order by (amt < 0), acct) lines,
           sum(amt) balance
    from summed group by dy, entry)
  select coalesce(jsonb_agg(jsonb_build_object('date', dy, 'entry', entry, 'lines', lines, 'balance', balance) order by dy, entry), '[]') into v from entries;
  return v;
end $$;

create or replace function app.save_acct_map(p_market_id uuid, p_map jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.can_export_books(p_market_id) then raise exception 'Not allowed'; end if;
  if jsonb_typeof(p_map) <> 'object' then raise exception 'Bad account list'; end if;
  insert into public.vm_settings (market_id) values (p_market_id) on conflict do nothing;
  update public.vm_settings set acct_map = p_map where market_id = p_market_id;
end $$;
create or replace function app.get_acct_map(p_market_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select acct_map from public.vm_settings where market_id = p_market_id), '{}') where app.can_export_books(p_market_id)
$$;

revoke execute on function app.acct_tender(text), app.can_export_books(uuid), app.accounting_journal(uuid, date, date), app.save_acct_map(uuid, jsonb), app.get_acct_map(uuid) from public, anon;
grant execute on function app.acct_tender(text), app.can_export_books(uuid), app.accounting_journal(uuid, date, date), app.save_acct_map(uuid, jsonb), app.get_acct_map(uuid) to authenticated;
create function public.accounting_journal(p_market_id uuid, p_from date, p_to date) returns jsonb language sql security invoker set search_path = '' as $$ select app.accounting_journal(p_market_id, p_from, p_to) $$;
create function public.save_acct_map(p_market_id uuid, p_map jsonb) returns void language sql security invoker set search_path = '' as $$ select app.save_acct_map(p_market_id, p_map) $$;
create function public.get_acct_map(p_market_id uuid) returns jsonb language sql security invoker set search_path = '' as $$ select app.get_acct_map(p_market_id) $$;
create function public.can_export_books(p_market_id uuid) returns boolean language sql security invoker set search_path = '' as $$ select app.can_export_books(p_market_id) $$;
revoke execute on function public.accounting_journal(uuid, date, date), public.save_acct_map(uuid, jsonb), public.get_acct_map(uuid), public.can_export_books(uuid) from public, anon;
grant execute on function public.accounting_journal(uuid, date, date), public.save_acct_map(uuid, jsonb), public.get_acct_map(uuid), public.can_export_books(uuid) to authenticated;
