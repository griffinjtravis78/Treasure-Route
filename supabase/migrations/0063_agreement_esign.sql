-- Booth rental agreements: a document builder (templates with fill-in fields) and electronic signing.
-- A sent version is frozen (text + SHA-256 fingerprint). The vendor signs, then the Market countersigns.
-- Clients never write these tables directly: every change goes through the functions below, which check who is acting.

create table if not exists public.vm_agreement_templates (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references public.markets(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  body text not null check (char_length(body) <= 60000),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists vm_agreement_templates_market_idx on public.vm_agreement_templates (market_id);
alter table public.vm_agreement_templates enable row level security;
create policy "team: read templates" on public.vm_agreement_templates for select to authenticated using (app.can(market_id, 'vendor_mgmt', 'view'));
create policy "team: change templates" on public.vm_agreement_templates for all to authenticated
  using (app.can(market_id, 'vendor_mgmt', 'edit')) with check (app.can(market_id, 'vendor_mgmt', 'edit'));

create table if not exists public.vm_agreement_docs (
  id uuid primary key default gen_random_uuid(),
  agreement_id uuid not null references public.vm_agreements(id) on delete cascade,
  market_id uuid not null references public.markets(id) on delete cascade,
  vendor_id uuid not null references public.vm_vendors(id) on delete cascade,
  version integer not null,
  title text not null,
  body text not null,
  body_sha256 text not null,
  status text not null default 'sent' check (status in ('sent', 'vendor_signed', 'signed', 'void')),
  sent_at timestamptz not null default now(),
  sent_by uuid,
  vendor_signer_name text, vendor_user_id uuid, vendor_signed_at timestamptz, vendor_ip text, vendor_device text,
  owner_signer_name text, owner_user_id uuid, owner_signed_at timestamptz, owner_ip text, owner_device text,
  voided_at timestamptz, void_reason text,
  unique (agreement_id, version)
);
create index if not exists vm_agreement_docs_vendor_idx on public.vm_agreement_docs (vendor_id, status);
create index if not exists vm_agreement_docs_market_idx on public.vm_agreement_docs (market_id, status);
alter table public.vm_agreement_docs enable row level security;
create policy "team: read agreement docs" on public.vm_agreement_docs for select to authenticated using (app.can(market_id, 'vendor_mgmt', 'view'));
create policy "vendor: read own agreement docs" on public.vm_agreement_docs for select to authenticated
  using (status <> 'void' and app.vm_enabled(market_id) and app.is_vendor_self(vendor_id));

create or replace function app.req_ip() returns text language sql stable set search_path = '' as $$
  select nullif(split_part(coalesce(current_setting('request.headers', true)::json ->> 'x-forwarded-for', ''), ',', 1), '') $$;
create or replace function app.sha256(p text) returns text language sql immutable set search_path = '' as $$
  select encode(extensions.digest(convert_to(p, 'UTF8'), 'sha256'), 'hex') $$;

-- Owner: freeze the text as the next version and send it to the vendor. Any earlier unsigned version is voided.
create or replace function app.agreement_send(p_agreement_id uuid, p_title text, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.vm_agreements; v public.vm_vendors; d public.vm_agreement_docs; n int; who uuid;
begin
  perform app.deny_anon();
  select * into a from public.vm_agreements where id = p_agreement_id;
  if not found or not app.can(a.market_id, 'vendor_mgmt', 'edit') then raise exception 'Agreement not found'; end if;
  if a.status <> 'active' then raise exception 'This agreement has ended'; end if;
  if coalesce(trim(p_body), '') = '' or char_length(p_body) > 60000 then raise exception 'The agreement text is empty or too long'; end if;
  if p_body ~ '\{\{[a-z_]+\}\}' then raise exception 'Fill in every {{field}} before sending: %', substring(p_body from '\{\{[a-z_]+\}\}'); end if;
  select * into v from public.vm_vendors where id = a.vendor_id;
  update public.vm_agreement_docs set status = 'void', voided_at = now(), void_reason = 'Replaced by a newer version'
    where agreement_id = a.id and status in ('sent', 'vendor_signed');
  select coalesce(max(version), 0) + 1 into n from public.vm_agreement_docs where agreement_id = a.id;
  insert into public.vm_agreement_docs (agreement_id, market_id, vendor_id, version, title, body, body_sha256, sent_by)
    values (a.id, a.market_id, a.vendor_id, n, coalesce(nullif(trim(p_title), ''), 'Booth rental agreement'), p_body, app.sha256(p_body), auth.uid())
    returning * into d;
  select s.owner_id into who from public.storefronts s where s.id = v.storefront_id;
  if who is not null then
    insert into public.notifications (user_id, title, body) values (who, 'Your rental agreement is ready to sign',
      format('%s sent %s (version %s). Open your Storefront dashboard → Money → Rent & agreement to review and sign.',
        (select name from public.markets where id = a.market_id), d.title, n));
  end if;
  perform app.log('agreement_sent', null, jsonb_build_object('doc_id', d.id, 'agreement_id', a.id, 'version', n));
  return jsonb_build_object('id', d.id, 'version', n, 'vendor_notified', who is not null);
end $$;

-- Vendor: sign the version they were sent.
create or replace function app.agreement_sign_vendor(p_doc_id uuid, p_name text, p_consent boolean, p_device text) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.vm_agreement_docs; who uuid;
begin
  perform app.deny_anon();
  select * into d from public.vm_agreement_docs where id = p_doc_id for update;
  if not found or not app.is_vendor_self(d.vendor_id) then raise exception 'Agreement not found'; end if;
  if d.status <> 'sent' then raise exception 'This version is not waiting for your signature'; end if;
  if not coalesce(p_consent, false) then raise exception 'Tick the box to agree to sign electronically'; end if;
  if char_length(trim(coalesce(p_name, ''))) < 3 then raise exception 'Type your full legal name to sign'; end if;
  if d.body_sha256 <> app.sha256(d.body) then raise exception 'This agreement changed after it was sent. Ask the Market to send it again'; end if;
  update public.vm_agreement_docs set status = 'vendor_signed', vendor_signer_name = trim(p_name), vendor_user_id = auth.uid(), vendor_signed_at = now(),
    vendor_ip = app.req_ip(), vendor_device = left(p_device, 300) where id = d.id;
  select owner_id into who from public.markets where id = d.market_id;
  if who is not null then
    insert into public.notifications (user_id, title, body) values (who, 'A vendor signed their rental agreement',
      format('%s signed %s (version %s). Countersign it in Vendor management → Agreements.', trim(p_name), d.title, d.version));
  end if;
end $$;

-- Owner: countersign. The signed copy is filed under the vendor's documents.
create or replace function app.agreement_countersign(p_doc_id uuid, p_name text, p_device text) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.vm_agreement_docs; who uuid;
begin
  perform app.deny_anon();
  select * into d from public.vm_agreement_docs where id = p_doc_id for update;
  if not found or not app.can(d.market_id, 'vendor_mgmt', 'edit') then raise exception 'Agreement not found'; end if;
  if d.status <> 'vendor_signed' then raise exception 'The vendor has not signed this version yet'; end if;
  if char_length(trim(coalesce(p_name, ''))) < 3 then raise exception 'Type your full legal name to sign'; end if;
  if d.body_sha256 <> app.sha256(d.body) then raise exception 'This agreement changed after it was sent'; end if;
  update public.vm_agreement_docs set status = 'signed', owner_signer_name = trim(p_name), owner_user_id = auth.uid(), owner_signed_at = now(),
    owner_ip = app.req_ip(), owner_device = left(p_device, 300) where id = d.id;
  insert into public.vm_documents (market_id, vendor_id, kind, reference, expires_on, notes)
    values (d.market_id, d.vendor_id, 'agreement', format('Version %s, signed %s', d.version, to_char(now() at time zone 'America/Chicago', 'Mon DD, YYYY')),
      (select end_on from public.vm_agreements where id = d.agreement_id), 'Signed electronically in Treasure Route. Fingerprint ' || left(d.body_sha256, 16));
  select s.owner_id into who from public.vm_vendors v join public.storefronts s on s.id = v.storefront_id where v.id = d.vendor_id;
  if who is not null then
    insert into public.notifications (user_id, title, body) values (who, 'Your rental agreement is fully signed',
      format('%s countersigned %s (version %s). Print or save a copy from Rent & agreement.', (select name from public.markets where id = d.market_id), d.title, d.version));
  end if;
  perform app.log('agreement_signed', null, jsonb_build_object('doc_id', d.id, 'version', d.version));
end $$;

-- Owner: withdraw a version that is not fully signed.
create or replace function app.agreement_void(p_doc_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.vm_agreement_docs;
begin
  perform app.deny_anon();
  select * into d from public.vm_agreement_docs where id = p_doc_id for update;
  if not found or not app.can(d.market_id, 'vendor_mgmt', 'edit') then raise exception 'Agreement not found'; end if;
  if d.status not in ('sent', 'vendor_signed') then raise exception 'Only a version that is not fully signed can be withdrawn. Send a new version instead'; end if;
  update public.vm_agreement_docs set status = 'void', voided_at = now(), void_reason = nullif(trim(p_reason), '') where id = d.id;
end $$;

create or replace function public.agreement_send(p_agreement_id uuid, p_title text, p_body text) returns jsonb language sql set search_path = '' as $$ select app.agreement_send(p_agreement_id, p_title, p_body) $$;
create or replace function public.agreement_sign_vendor(p_doc_id uuid, p_name text, p_consent boolean, p_device text) returns void language sql set search_path = '' as $$ select app.agreement_sign_vendor(p_doc_id, p_name, p_consent, p_device) $$;
create or replace function public.agreement_countersign(p_doc_id uuid, p_name text, p_device text) returns void language sql set search_path = '' as $$ select app.agreement_countersign(p_doc_id, p_name, p_device) $$;
create or replace function public.agreement_void(p_doc_id uuid, p_reason text) returns void language sql set search_path = '' as $$ select app.agreement_void(p_doc_id, p_reason) $$;

revoke execute on function app.agreement_send(uuid, text, text), app.agreement_sign_vendor(uuid, text, boolean, text), app.agreement_countersign(uuid, text, text),
  app.agreement_void(uuid, text), app.req_ip(), app.sha256(text) from public, anon;
grant execute on function app.agreement_send(uuid, text, text), app.agreement_sign_vendor(uuid, text, boolean, text), app.agreement_countersign(uuid, text, text),
  app.agreement_void(uuid, text), app.req_ip(), app.sha256(text) to authenticated;
revoke execute on function public.agreement_send(uuid, text, text), public.agreement_sign_vendor(uuid, text, boolean, text), public.agreement_countersign(uuid, text, text),
  public.agreement_void(uuid, text) from public, anon;
grant execute on function public.agreement_send(uuid, text, text), public.agreement_sign_vendor(uuid, text, boolean, text), public.agreement_countersign(uuid, text, text),
  public.agreement_void(uuid, text) to authenticated;
grant select on public.vm_agreement_docs to authenticated;
grant select, insert, update, delete on public.vm_agreement_templates to authenticated;
create policy "no anonymous template inserts" on public.vm_agreement_templates as restrictive for insert to authenticated with check ((select app.anon_ok()));
create policy "no anonymous template updates" on public.vm_agreement_templates as restrictive for update to authenticated using ((select app.anon_ok()));
create policy "no anonymous template deletes" on public.vm_agreement_templates as restrictive for delete to authenticated using ((select app.anon_ok()));
