-- Stops Along the Way: signed gift agreements, the sponsor's guarantee, and permission to issue gifts digitally.

alter table public.stops
  add column agreement_signed_at timestamptz,        -- null = no agreement on file
  add column digital_ok boolean not null default false,
  add column honor_months integer check (honor_months is null or honor_months >= 12),
  add column certificate_value text,
  add column certificate_terms text;

-- The signed record itself (signer contact details stay private: admins only).
create table public.stop_agreements (
  id uuid primary key default gen_random_uuid(),
  stop_id uuid not null references public.stops(id) on delete cascade,
  agreement_version text not null,
  signer_name text not null, signer_title text, signer_email text, signer_phone text,
  authorized boolean not null check (authorized),       -- "I am authorized to sign for this business"
  guarantee_accepted boolean not null check (guarantee_accepted),
  digital_ok boolean not null,
  certificate_value text not null,
  certificates_per_period integer not null check (certificates_per_period > 0),
  period text not null check (period in ('monthly','quarterly')),
  honor_months integer not null check (honor_months >= 12),
  certificate_terms text,
  signed_at timestamptz not null default now(),
  recorded_by uuid references public.profiles(id)
);
alter table public.stop_agreements enable row level security;
create policy "admins read stop agreements" on public.stop_agreements for select to authenticated using ((select app.is_admin()));
grant select on public.stop_agreements to authenticated;

create or replace function app.admin_record_stop_agreement(p_stop_id uuid, p_version text, p_signer_name text, p_signer_title text,
  p_signer_email text, p_signer_phone text, p_authorized boolean, p_guarantee boolean, p_digital_ok boolean,
  p_value text, p_count integer, p_period text, p_honor_months integer, p_terms text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform app.require_admin();
  if not coalesce(p_authorized, false) then raise exception 'The signer must confirm they are authorized to sign for the business'; end if;
  if not coalesce(p_guarantee, false) then raise exception 'The sponsor must accept the gift guarantee'; end if;
  if coalesce(p_honor_months, 0) < 12 then raise exception 'Gifts must be honored for at least 12 months'; end if;
  insert into public.stop_agreements (stop_id, agreement_version, signer_name, signer_title, signer_email, signer_phone, authorized,
      guarantee_accepted, digital_ok, certificate_value, certificates_per_period, period, honor_months, certificate_terms, recorded_by)
    values (p_stop_id, p_version, p_signer_name, p_signer_title, p_signer_email, p_signer_phone, true, true, coalesce(p_digital_ok, false),
      p_value, p_count, p_period, p_honor_months, p_terms, auth.uid())
    returning id into v_id;
  update public.stops set agreement_signed_at = now(), digital_ok = coalesce(p_digital_ok, false), honor_months = p_honor_months,
      certificate_value = p_value, certificate_terms = p_terms, donation_plan = p_period
    where id = p_stop_id;
  perform app.log('stop_agreement', null, jsonb_build_object('stop_id', p_stop_id, 'agreement_id', v_id, 'digital_ok', p_digital_ok));
  return v_id;
end $$;
revoke all on function app.admin_record_stop_agreement(uuid, text, text, text, text, text, boolean, boolean, boolean, text, integer, text, integer, text) from public, anon, authenticated;
grant execute on function app.admin_record_stop_agreement(uuid, text, text, text, text, text, boolean, boolean, boolean, text, integer, text, integer, text) to authenticated;

create function public.admin_record_stop_agreement(p_stop_id uuid, p_version text, p_signer_name text, p_signer_title text,
  p_signer_email text, p_signer_phone text, p_authorized boolean, p_guarantee boolean, p_digital_ok boolean,
  p_value text, p_count integer, p_period text, p_honor_months integer, p_terms text) returns uuid
language sql security invoker set search_path = '' as $$
  select app.admin_record_stop_agreement(p_stop_id, p_version, p_signer_name, p_signer_title, p_signer_email, p_signer_phone,
    p_authorized, p_guarantee, p_digital_ok, p_value, p_count, p_period, p_honor_months, p_terms) $$;
revoke execute on function public.admin_record_stop_agreement(uuid, text, text, text, text, text, boolean, boolean, boolean, text, integer, text, integer, text) from public, anon, authenticated;
grant execute on function public.admin_record_stop_agreement(uuid, text, text, text, text, text, boolean, boolean, boolean, text, integer, text, integer, text) to authenticated;
