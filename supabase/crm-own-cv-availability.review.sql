-- Explicit owner CV use policy; not an antivirus verdict. Production baseline 15/12/2026.
-- No scan fields, source rows, assignments, grants or objects are rewritten by hand.
begin;
set local lock_timeout='3s';
set local statement_timeout='30s';
alter table public.portfolio_crm_files add column usage_eligible boolean generated always as (
 coalesce((scan_status='clean' and scan_sha=sha) or
 (scan_status='pending' and scan_sha is null and library_kind in ('general','personalizado') and mime='application/pdf' and not reusable and size between 16 and 5242880 and sha ~ '^[a-f0-9]{64}$'),false)
) stored;
comment on column public.portfolio_crm_files.usage_eligible is 'Derived usage eligibility, not malware clearance. Owner CV exception only; bytes must still be checked on use. Archive/expiry constraints are operation-specific.';
alter policy "CGA mail files owner reads" on storage.objects using (
 bucket_id='cga-mail-files' and exists(select 1 from public.portfolio_crm_files f where f.user_id=(select auth.uid()) and f.usage_eligible and objects.name=f.user_id::text||'/'||f.id::text));
alter policy "CGA mail files read ceiling" on storage.objects using (
 bucket_id<>'cga-mail-files' or exists(select 1 from public.portfolio_crm_files f where f.user_id=(select auth.uid()) and f.usage_eligible and objects.name=f.user_id::text||'/'||f.id::text));
-- Preserve existing function identities, privileges, admin checks, assignment lifecycle and revocation.
CREATE OR REPLACE FUNCTION cga_document_private.set_request_cv(p_lead uuid, p_file uuid, p_expected uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare l public.portfolio_cv_leads%rowtype; f public.portfolio_crm_files%rowtype; old_id uuid; assigned uuid; actor uuid;
begin
 actor:=cga_document_private.require_admin();
 select * into l from public.portfolio_cv_leads where id=p_lead for update;
 if not found then raise exception 'Request unavailable' using errcode='42501'; end if;
 old_id:=l.cv_document_id;
 if old_id is not null and not exists(select 1 from public.portfolio_cv_documents d join public.portfolio_crm_files source_file on source_file.id=d.library_file_id where d.id=old_id and d.lead_id=l.id and d.retired_at is null and source_file.user_id=actor) then raise exception 'Current assignment unavailable' using errcode='42501'; end if;
 if old_id is distinct from p_expected then raise exception 'Assignment changed; refresh' using errcode='40001'; end if;
 if p_file is not null then
  select * into f from public.portfolio_crm_files where id=p_file and user_id=actor and library_kind in ('general','personalizado') and library_expires_at is null and not library_archived and mime='application/pdf' and usage_eligible and (scan_status='clean' or exists(select 1 from storage.objects o where o.bucket_id='cga-mail-files' and o.name=portfolio_crm_files.user_id::text||'/'||portfolio_crm_files.id::text));
  if not found then raise exception 'CV unavailable' using errcode='42501'; end if;
  if exists(select 1 from public.portfolio_cv_documents where id=old_id and lead_id=l.id and library_file_id=p_file and retired_at is null) then return old_id; end if;
 elsif old_id is null then return null;
 end if;
 if old_id is not null then
  update public.portfolio_cv_documents set retired_at=now(),portal_token_hash=null,portal_expires_at=null where id=old_id and lead_id=l.id and retired_at is null;
  if not found then raise exception 'Current assignment unavailable' using errcode='42501'; end if;
 end if;
 if p_file is not null then
  insert into public.portfolio_cv_documents(lead_id,company_name,ruc,role_name,original_filename,library_file_id,is_active,is_main,application_status)
  values(l.id,l.company_name,l.ruc,coalesce(nullif(btrim(l.position_or_project),''),'CV personalizado'),f.name,f.id,false,false,'preparado') returning id into assigned;
 end if;
 update public.portfolio_cv_leads set cv_document_id=assigned where id=l.id;
 if not found then raise exception 'Request update failed' using errcode='42501'; end if;
 insert into public.portfolio_cv_lead_activities(lead_id,event_type,details) values(l.id,
  case when assigned is null then 'cv_retirado' when old_id is null then 'cv_asociado' else 'cv_reemplazado' end,
  jsonb_build_object('cv_id',assigned,'previous_cv_id',old_id));
 return assigned;
end $function$;

CREATE OR REPLACE FUNCTION cga_document_private.set_request_publication(p_lead uuid, p_expected uuid, p_hash text)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid; l public.portfolio_cv_leads%rowtype; d public.portfolio_cv_documents%rowtype; expiry timestamptz;
begin
 actor:=cga_document_private.require_admin();
 select * into l from public.portfolio_cv_leads where id=p_lead for update;
 if not found or p_expected is null or l.cv_document_id is distinct from p_expected then raise exception 'Assignment unavailable or changed' using errcode='42501'; end if;
 select * into d from public.portfolio_cv_documents where id=p_expected and lead_id=p_lead and retired_at is null for update;
 if not found or not exists(select 1 from public.portfolio_crm_files f where f.id=d.library_file_id and f.user_id=actor) then raise exception 'Assignment unavailable' using errcode='42501'; end if;
 if p_hash is not null then
  if p_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid grant' using errcode='22023'; end if;
  if not exists(select 1 from public.portfolio_crm_files f where f.id=d.library_file_id and f.user_id=actor and f.library_kind in ('general','personalizado') and f.library_expires_at is null and not f.library_archived and f.mime='application/pdf' and f.usage_eligible and (f.scan_status='clean' or exists(select 1 from storage.objects o where o.bucket_id='cga-mail-files' and o.name=f.user_id::text||'/'||f.id::text))) then raise exception 'CV unavailable' using errcode='42501'; end if;
  expiry:=now()+interval '7 days';
 elsif d.portal_token_hash is null then return null;
 end if;
 update public.portfolio_cv_documents set portal_token_hash=p_hash,portal_expires_at=expiry where id=d.id;
 insert into public.portfolio_cv_lead_activities(lead_id,event_type,details) values(l.id,case when p_hash is null then 'cv_revocado' else 'cv_publicado' end,jsonb_build_object('cv_id',d.id,'expires_at',expiry));
 return expiry;
end $function$;

CREATE OR REPLACE FUNCTION public.guard_portfolio_cv_library_reference()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare f public.portfolio_crm_files%rowtype;
begin
 if tg_op='UPDATE' then
  if new.library_file_id is distinct from old.library_file_id then raise exception 'CV source is immutable' using errcode='23514'; end if;
  if new.library_file_id is not null and new.original_filename is distinct from old.original_filename then raise exception 'CV filename is immutable' using errcode='23514'; end if;
 end if;
 if new.library_file_id is not null and (tg_op='INSERT' or (tg_op='UPDATE' and new.is_active and not old.is_active)) then
  select * into f from public.portfolio_crm_files where id=new.library_file_id;
  if not found or f.user_id is distinct from (select auth.uid()) or f.library_kind is null or f.library_kind not in ('general','personalizado') or f.library_expires_at is not null or f.library_archived or f.mime<>'application/pdf' or not f.usage_eligible or (f.scan_status='pending' and not exists(select 1 from storage.objects o where o.bucket_id='cga-mail-files' and o.name=f.user_id::text||'/'||f.id::text)) then
   raise exception 'CV unavailable' using errcode='23514';
  end if;
  new.original_filename=f.name;
 end if;
 return new;
end $function$;

CREATE OR REPLACE FUNCTION public.resolve_portfolio_request_publication(p_hash text, p_ruc text)
 RETURNS TABLE(id uuid, company_name text, role_name text, portal_expires_at timestamp with time zone, storage_path text, original_filename text, library_file_id uuid)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select d.id,d.company_name,d.role_name,d.portal_expires_at,d.storage_path,d.original_filename,d.library_file_id
 from public.portfolio_cv_documents d join public.portfolio_cv_leads l on l.id=d.lead_id and l.cv_document_id=d.id
 join public.portfolio_crm_files f on f.id=d.library_file_id
 where p_hash ~ '^[0-9a-f]{64}$' and d.portal_token_hash=p_hash and d.portal_expires_at>now()
 and d.retired_at is null and l.ruc=p_ruc and f.library_kind in ('general','personalizado') and f.library_expires_at is null and f.mime='application/pdf' and f.usage_eligible and (f.scan_status='clean' or exists(select 1 from storage.objects o where o.bucket_id='cga-mail-files' and o.name=f.user_id::text||'/'||f.id::text))
$function$;

commit;
