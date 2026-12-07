-- Data import: vendors, spaces, inventory and opening balances from a spreadsheet.
-- Each import is all-or-nothing: if any row has a problem, nothing is saved and every problem is listed.
-- Every row an import creates is tagged with the import, so a recent import can be undone while nothing has happened to it yet.
-- Permission follows the modules: vendors and spaces need Vendor management: Edit (or Inventory: Manage / Floor plan: Edit),
-- items need Inventory: Edit, opening balances need Vendor management: Manage.

create unique index if not exists vm_vendors_market_code on public.vm_vendors (market_id, vendor_code);

create table public.vm_imports (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets(id) on delete cascade,
  kind text not null check (kind in ('vendors','spaces','items','balances')),
  file_name text check (char_length(file_name) <= 200),
  rows_added integer not null default 0,
  rows_skipped integer not null default 0,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  undone_at timestamptz
);
alter table public.vm_imports enable row level security;
revoke all on public.vm_imports from anon;
grant select on public.vm_imports to authenticated;
create policy "team: read imports" on public.vm_imports for select to authenticated
  using (app.can(market_id, 'vendor_mgmt', 'view') or app.can(market_id, 'inventory', 'view') or app.can(market_id, 'floor_plan', 'view'));

alter table public.vm_vendors add column if not exists import_id uuid references public.vm_imports(id) on delete set null;
alter table public.vm_spaces add column if not exists import_id uuid references public.vm_imports(id) on delete set null;
alter table public.vm_items add column if not exists import_id uuid references public.vm_imports(id) on delete set null;
alter table public.vm_ledger add column if not exists import_id uuid references public.vm_imports(id) on delete set null;

-- Keep tag numbers a Market already printed; otherwise number as before. Imported numbers never collide with later ones.
create or replace function app.vm_item_sku() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v public.vm_vendors; n int;
begin
  select * into v from public.vm_vendors where id = new.vendor_id for update;
  if v.market_id is distinct from new.market_id then raise exception 'That vendor belongs to a different Market'; end if;
  if tg_op = 'INSERT' then
    if coalesce(trim(new.sku), '') = '' then
      new.sku := v.vendor_code || '-' || lpad(v.next_item_no::text, 4, '0');
      update public.vm_vendors set next_item_no = next_item_no + 1 where id = v.id;
    else
      new.sku := upper(trim(new.sku));
      if new.sku ~ ('^' || v.vendor_code || '-[0-9]+$') then
        n := substring(new.sku from length(v.vendor_code) + 2)::int;
        update public.vm_vendors set next_item_no = greatest(next_item_no, n + 1) where id = v.id;
      end if;
    end if;
  else
    new.sku := old.sku; new.updated_at := now();
  end if;
  return new;
end $$;

create or replace function app.import_money(p text) returns integer language sql immutable set search_path = '' as $$
  select case when nullif(regexp_replace(coalesce(p, ''), '[$,\s]', '', 'g'), '') is null then null
              else round(regexp_replace(p, '[$,\s]', '', 'g')::numeric * 100)::int end
$$;
create or replace function app.import_bool(p text, p_default boolean) returns boolean language sql immutable set search_path = '' as $$
  select case when lower(trim(coalesce(p, ''))) in ('y','yes','true','1','x') then true when lower(trim(coalesce(p, ''))) in ('n','no','false','0') then false else p_default end
$$;

-- p_rows: array of objects keyed by our field names (the screen maps the spreadsheet's columns to them).
create or replace function app.import_rows(p_market_id uuid, p_kind text, p_rows jsonb, p_file text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_imp uuid; r jsonb; i int := 0; errs text[] := '{}'; v_add int := 0; v_skip int := 0; v_vendor uuid; v_cents int; v_txt text; v_name text; v_status text;
  v_seen text[] := '{}';
begin
  if p_kind = 'vendors' and not (app.can(p_market_id, 'vendor_mgmt', 'edit') or app.can(p_market_id, 'inventory', 'manage')) then raise exception 'You need Vendor management: Edit to import vendors'; end if;
  if p_kind = 'spaces' and not (app.can(p_market_id, 'vendor_mgmt', 'edit') or app.can(p_market_id, 'floor_plan', 'edit')) then raise exception 'You need Vendor management or Floor plan: Edit to import spaces'; end if;
  if p_kind = 'items' and not app.can(p_market_id, 'inventory', 'edit') then raise exception 'You need Inventory: Edit to import items'; end if;
  if p_kind = 'balances' and not app.can(p_market_id, 'vendor_mgmt', 'manage') then raise exception 'You need Vendor management: Manage to import balances'; end if;
  if p_kind not in ('vendors','spaces','items','balances') then raise exception 'Unknown import'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'The file has no rows'; end if;
  if jsonb_array_length(p_rows) > 5000 then raise exception 'Import up to 5,000 rows at a time; split the file'; end if;

  insert into public.vm_imports (market_id, kind, file_name) values (p_market_id, p_kind, left(p_file, 200)) returning id into v_imp;

  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    begin
      if p_kind = 'vendors' then
        v_name := nullif(trim(r ->> 'name'), '');
        if v_name is null then raise exception 'name is missing'; end if;
        v_txt := nullif(upper(regexp_replace(coalesce(r ->> 'vendor_code', ''), '\s', '', 'g')), '');
        if v_txt is not null and v_txt !~ '^[A-Z0-9]{1,8}$' then raise exception 'vendor number "%" must be 1 to 8 letters or digits', v_txt; end if;
        if v_txt = any (v_seen) then raise exception 'vendor number % is in the file twice', v_txt; end if;
        v_status := coalesce(nullif(lower(trim(r ->> 'status')), ''), 'active');
        v_status := case when v_status in ('inactive','left','gone','former') then 'former' when v_status in ('waiting','waitlist','wait list') then 'waitlist' else v_status end;
        if v_status not in ('active','applicant','waitlist','former') then raise exception 'status "%" should be active, applicant, waitlist or former', r ->> 'status'; end if;
        if v_txt is not null then v_seen := v_seen || v_txt; end if;
        -- already here (same number, email or name): skip it rather than duplicate
        if exists (select 1 from public.vm_vendors where market_id = p_market_id and (vendor_code = v_txt
                   or (nullif(lower(trim(r ->> 'email')), '') is not null and lower(email) = lower(trim(r ->> 'email'))) or lower(name) = lower(v_name))) then
          v_skip := v_skip + 1; continue; end if;
        insert into public.vm_vendors (market_id, name, business_name, email, phone, status, categories, notes, vendor_code, commission_pct, import_id)
          values (p_market_id, left(v_name, 120), nullif(left(trim(r ->> 'business_name'), 120), ''), nullif(left(lower(trim(r ->> 'email')), 160), ''),
                  nullif(left(trim(r ->> 'phone'), 40), ''), v_status, nullif(left(trim(r ->> 'categories'), 200), ''),
                  nullif(left(trim(r ->> 'notes'), 2000), ''), v_txt, nullif(regexp_replace(coalesce(r ->> 'commission_pct', ''), '[%\s]', '', 'g'), '')::numeric, v_imp);
        v_add := v_add + 1;

      elsif p_kind = 'spaces' then
        v_name := nullif(trim(r ->> 'label'), '');
        if v_name is null then raise exception 'space name is missing'; end if;
        if exists (select 1 from public.vm_spaces where market_id = p_market_id and lower(label) = lower(v_name)) then v_skip := v_skip + 1; continue; end if;
        v_status := coalesce(nullif(lower(trim(r ->> 'kind')), ''), 'booth');
        if v_status not in ('booth','case','shelf','wall','outdoor','other') then raise exception 'type "%" should be booth, case, shelf, wall, outdoor or other', r ->> 'kind'; end if;
        insert into public.vm_spaces (market_id, label, kind, size, monthly_rate_cents, status, notes, import_id)
          values (p_market_id, left(v_name, 40), v_status, nullif(left(trim(r ->> 'size'), 40), ''),
                  app.import_money(r ->> 'monthly_rent'), case when lower(trim(coalesce(r ->> 'status', ''))) in ('held','inactive') then lower(trim(r ->> 'status')) else 'available' end, nullif(left(trim(r ->> 'notes'), 500), ''), v_imp);
        v_add := v_add + 1;

      elsif p_kind = 'items' then
        v_txt := nullif(trim(r ->> 'vendor'), '');
        if v_txt is null then raise exception 'vendor is missing'; end if;
        select id into v_vendor from public.vm_vendors where market_id = p_market_id and (vendor_code = upper(v_txt) or lower(name) = lower(v_txt)) order by (vendor_code = upper(v_txt)) desc limit 1;
        if v_vendor is null then raise exception 'no vendor "%" (use their vendor number or exact name; import vendors first)', v_txt; end if;
        if nullif(trim(r ->> 'title'), '') is null then raise exception 'item name is missing'; end if;
        v_cents := app.import_money(r ->> 'price');
        if v_cents is null or v_cents < 0 then raise exception 'price "%" is not a number', r ->> 'price'; end if;
        v_txt := nullif(upper(trim(r ->> 'sku')), '');
        if v_txt is not null then
          if v_txt = any (v_seen) then raise exception 'tag % is in the file twice', v_txt; end if;
          v_seen := v_seen || v_txt;
          if exists (select 1 from public.vm_items where market_id = p_market_id and sku = v_txt) then v_skip := v_skip + 1; continue; end if;
        end if;
        insert into public.vm_items (market_id, vendor_id, sku, title, description, category, price_cents, quantity, taxable, consignment, import_id)
          values (p_market_id, v_vendor, v_txt, left(trim(r ->> 'title'), 120), nullif(left(trim(r ->> 'description'), 1000), ''), nullif(left(trim(r ->> 'category'), 60), ''),
                  v_cents, coalesce(nullif(regexp_replace(coalesce(r ->> 'quantity', ''), '\D', '', 'g'), '')::int, 1),
                  app.import_bool(r ->> 'taxable', true), app.import_bool(r ->> 'consignment', false), v_imp);
        v_add := v_add + 1;

      elsif p_kind = 'balances' then
        v_txt := nullif(trim(r ->> 'vendor'), '');
        select id into v_vendor from public.vm_vendors where market_id = p_market_id and (vendor_code = upper(coalesce(v_txt, '')) or lower(name) = lower(coalesce(v_txt, ''))) order by (vendor_code = upper(coalesce(v_txt, ''))) desc limit 1;
        if v_vendor is null then raise exception 'no vendor "%"', coalesce(v_txt, ''); end if;
        v_cents := app.import_money(r ->> 'amount');
        if v_cents is null then raise exception 'amount "%" is not a number', r ->> 'amount'; end if;
        if v_cents = 0 then v_skip := v_skip + 1; continue; end if;
        insert into public.vm_ledger (market_id, vendor_id, entry_on, kind, amount_cents, memo, created_by, import_id)
          values (p_market_id, v_vendor, coalesce(nullif(trim(r ->> 'as_of'), '')::date, current_date), case when v_cents > 0 then 'other_charge' else 'credit' end, abs(v_cents),
                  left(coalesce(nullif(trim(r ->> 'memo'), ''), 'Opening balance from previous system'), 300), auth.uid(), v_imp);
        v_add := v_add + 1;
      end if;
    exception when others then
      errs := errs || format('Row %s: %s', i + 1, sqlerrm);  -- +1: the spreadsheet's header is row 1
      if cardinality(errs) >= 50 then exit; end if;
    end;
  end loop;

  if cardinality(errs) > 0 then
    raise exception 'Nothing was imported. Fix these and try again:%', E'\n' || array_to_string(errs, E'\n');
  end if;
  update public.vm_imports set rows_added = v_add, rows_skipped = v_skip where id = v_imp;
  perform app.log('data_import', null, jsonb_build_object('market_id', p_market_id, 'kind', p_kind, 'import', v_imp, 'added', v_add, 'skipped', v_skip));
  return jsonb_build_object('id', v_imp, 'added', v_add, 'skipped', v_skip);
end $$;

-- Undo an import from the last 14 days, only while nothing has happened to what it created.
create or replace function app.import_undo(p_import_id uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare im public.vm_imports; n int;
begin
  select * into im from public.vm_imports where id = p_import_id for update;
  if not found then raise exception 'Import not found'; end if;
  if im.kind in ('vendors','spaces') and not (app.can(im.market_id, 'vendor_mgmt', 'edit') or app.can(im.market_id, 'inventory', 'manage') or app.can(im.market_id, 'floor_plan', 'edit')) then raise exception 'Not allowed'; end if;
  if im.kind = 'items' and not app.can(im.market_id, 'inventory', 'edit') then raise exception 'Not allowed'; end if;
  if im.kind = 'balances' and not app.can(im.market_id, 'vendor_mgmt', 'manage') then raise exception 'Not allowed'; end if;
  if im.undone_at is not null then raise exception 'Already undone'; end if;
  if im.created_at < now() - interval '14 days' then raise exception 'Imports can be undone for 14 days'; end if;
  if im.kind = 'vendors' then
    if exists (select 1 from public.vm_vendors v where v.import_id = im.id and (
         exists (select 1 from public.vm_items where vendor_id = v.id) or exists (select 1 from public.vm_ledger where vendor_id = v.id)
         or exists (select 1 from public.vm_agreements where vendor_id = v.id) or exists (select 1 from public.vm_sale_lines where vendor_id = v.id))) then
      raise exception 'Some imported vendors already have items, agreements or account entries. Undo those first or edit vendors by hand'; end if;
    delete from public.vm_vendors where import_id = im.id;
  elsif im.kind = 'spaces' then
    if exists (select 1 from public.vm_spaces s where s.import_id = im.id and exists (select 1 from public.vm_agreements where space_id = s.id)) then
      raise exception 'Some imported spaces are already on agreements'; end if;
    delete from public.vm_spaces where import_id = im.id;
  elsif im.kind = 'items' then
    if exists (select 1 from public.vm_items i where i.import_id = im.id and (i.status <> 'available' or exists (select 1 from public.vm_sale_lines where item_id = i.id))) then
      raise exception 'Some imported items have been sold or put on hold'; end if;
    delete from public.vm_items where import_id = im.id;
  else
    if exists (select 1 from public.vm_ledger where import_id = im.id and settlement_id is not null) then raise exception 'Some balances are already in a settlement'; end if;
    delete from public.vm_ledger where import_id = im.id;
  end if;
  get diagnostics n = row_count;
  update public.vm_imports set undone_at = now() where id = im.id;
  perform app.log('data_import_undone', null, jsonb_build_object('market_id', im.market_id, 'import', im.id, 'removed', n));
  return n;
end $$;

revoke execute on function app.import_money(text), app.import_bool(text, boolean), app.import_rows(uuid, text, jsonb, text), app.import_undo(uuid) from public, anon;
grant execute on function app.import_money(text), app.import_bool(text, boolean), app.import_rows(uuid, text, jsonb, text), app.import_undo(uuid) to authenticated;
create function public.import_rows(p_market_id uuid, p_kind text, p_rows jsonb, p_file text default null) returns jsonb language sql security invoker set search_path = '' as $$ select app.import_rows(p_market_id, p_kind, p_rows, p_file) $$;
create function public.import_undo(p_import_id uuid) returns integer language sql security invoker set search_path = '' as $$ select app.import_undo(p_import_id) $$;
revoke execute on function public.import_rows(uuid, text, jsonb, text), public.import_undo(uuid) from public, anon;
grant execute on function public.import_rows(uuid, text, jsonb, text), public.import_undo(uuid) to authenticated;
