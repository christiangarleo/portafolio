-- R07 isolated dependency fixture: catalog definitions, no production rows.
\set ON_ERROR_STOP on
create schema cga_document_private;
revoke all on schema cga_document_private from public,anon,authenticated,service_role;
grant usage on schema cga_document_private to authenticated,service_role;
create table cga_document_private.file_cleanup(
 file_id uuid primary key,owner_id uuid,lease_id uuid,lease_until timestamptz,
 attempts integer not null default 0,completed_at timestamptz,
 constraint cga_cleanup_shape check ((completed_at is null and owner_id is not null and lease_id is not null and lease_until is not null) or (completed_at is not null and owner_id is null and lease_id is null and lease_until is null))
);
alter table cga_document_private.file_cleanup enable row level security;
revoke all on cga_document_private.file_cleanup from public,anon,authenticated,service_role;
create schema cga_mail_schedule_private;
revoke all on schema cga_mail_schedule_private from public,anon,authenticated,service_role;
grant usage on schema cga_mail_schedule_private to service_role;
create table cga_mail_schedule_private.nonce(digest text primary key,expires_at timestamptz not null);
alter table cga_mail_schedule_private.nonce enable row level security;
revoke all on cga_mail_schedule_private.nonce from public,anon,authenticated,service_role;
grant select,delete on cga_mail_schedule_private.nonce to service_role;
grant DELETE on cga_document_private.file_cleanup to service_role;
grant INSERT on cga_document_private.file_cleanup to service_role;
grant SELECT on cga_document_private.file_cleanup to service_role;
grant UPDATE on cga_document_private.file_cleanup to service_role;
CREATE OR REPLACE FUNCTION cga_document_private.guard_file_lifetime()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if tg_op='INSERT' then
  if exists(select 1 from cga_document_private.file_cleanup t where t.file_id=new.id) then raise exception 'Retired document id cannot be reused' using errcode='23514';end if;
  if new.library_retention_days is null then new.library_expires_at:=null;
  elsif new.library_retention_days in (1,3,7,15,30) and new.library_kind is not null then new.library_expires_at:=clock_timestamp()+make_interval(days=>new.library_retention_days);
  else raise exception 'Invalid file retention' using errcode='23514';end if;
 elsif new.library_retention_days is distinct from old.library_retention_days or new.library_expires_at is distinct from old.library_expires_at then
  raise exception 'File retention is immutable' using errcode='23514';
 end if;
 return new;
end$function$;
revoke all on function cga_document_private.guard_file_lifetime() from public,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.cga_claim_scheduled_mail(p_nonce text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare job public.portfolio_crm_scheduled_mail%rowtype; consumed text;
begin
 if current_user<>'service_role' or p_nonce is null or p_nonce !~ '^[a-f0-9]{64}$' then return null;end if;
 delete from cga_mail_schedule_private.nonce where digest=encode(sha256(convert_to(p_nonce,'UTF8')),'hex') and expires_at>clock_timestamp() returning digest into consumed;
 if consumed is null or not exists(select 1 from public.portfolio_crm_schedule_control where enabled) then return null;end if;
 select * into job from public.portfolio_crm_scheduled_mail where status='scheduled' and scheduled_at<=clock_timestamp() order by scheduled_at,id for update skip locked limit 1;
 if not found then return null;end if;
 update public.portfolio_crm_scheduled_mail set status='dispatching',claimed_at=clock_timestamp() where id=job.id;
 return jsonb_build_object('id',job.id,'actor_id',job.actor_id,'payload',job.payload);
end$function$;
revoke all on function public.cga_claim_scheduled_mail(text) from public,anon,authenticated,service_role;
grant execute on function public.cga_claim_scheduled_mail(text) to service_role;
CREATE OR REPLACE FUNCTION public.cga_enqueue_scheduled_mail(p_id uuid, p_actor uuid, p_payload jsonb, p_when timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare prior public.portfolio_crm_scheduled_mail%rowtype;
begin
 if current_user<>'service_role' then raise exception 'forbidden';end if;
 if not exists(select 1 from public.portfolio_cv_admins where user_id=p_actor) then return jsonb_build_object('status','forbidden');end if;
 perform pg_advisory_xact_lock(120039871,20261206);
 select * into prior from public.portfolio_crm_scheduled_mail where id=p_id;
 if found then
  if prior.actor_id is distinct from p_actor or prior.payload is distinct from p_payload or prior.scheduled_at is distinct from p_when then return jsonb_build_object('status','conflict');end if;
  return jsonb_build_object('status',prior.status,'existing',true);
 end if;
 if not exists(select 1 from public.portfolio_crm_schedule_control where enabled) then return jsonb_build_object('status','schedule_disabled');end if;
 if p_when is null or p_when<clock_timestamp()+interval '1 minute' or p_when>clock_timestamp()+interval '30 days' then return jsonb_build_object('status','invalid_date');end if;
 if exists(select 1 from public.portfolio_crm_mail where id=p_id) then return jsonb_build_object('status','conflict');end if;
 if (select count(*) from public.portfolio_crm_scheduled_mail where actor_id=p_actor and status in ('scheduled','dispatching'))>=50 then return jsonb_build_object('status','limit');end if;
 insert into public.portfolio_crm_scheduled_mail(id,actor_id,payload,scheduled_at) values(p_id,p_actor,p_payload,p_when);
 return jsonb_build_object('status','scheduled');
end$function$;
revoke all on function public.cga_enqueue_scheduled_mail(uuid,uuid,jsonb,timestamp with time zone) from public,anon,authenticated,service_role;
grant execute on function public.cga_enqueue_scheduled_mail(uuid,uuid,jsonb,timestamp with time zone) to service_role;
CREATE OR REPLACE FUNCTION public.guard_portfolio_cv_direct_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if current_user in ('authenticated','anon') then raise exception 'Assignment changes require RPC' using errcode='42501'; end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $function$;
revoke all on function public.guard_portfolio_cv_direct_write() from public,anon,authenticated,service_role;
grant execute on function public.guard_portfolio_cv_direct_write() to service_role;
CREATE OR REPLACE FUNCTION public.guard_portfolio_cv_lead_pointer()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if current_user in ('authenticated','anon') and ((tg_op='INSERT' and new.cv_document_id is not null) or (tg_op='UPDATE' and new.cv_document_id is distinct from old.cv_document_id)) then
  raise exception 'Assignment changes require the RPC' using errcode='42501';
 end if;
 if new.cv_document_id is not null and not exists(select 1 from public.portfolio_cv_documents d where d.id=new.cv_document_id and d.lead_id=new.id and d.retired_at is null) then
  raise exception 'CV does not belong to this request' using errcode='23514';
 end if;
 return new;
end $function$;
revoke all on function public.guard_portfolio_cv_lead_pointer() from public,anon,authenticated,service_role;
grant execute on function public.guard_portfolio_cv_lead_pointer() to service_role;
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
  if not found or f.user_id is distinct from (select auth.uid()) or f.library_kind is null or f.library_kind not in ('general','personalizado') or f.library_expires_at is not null or f.library_archived or f.mime<>'application/pdf' or f.scan_status<>'clean' or f.scan_sha is distinct from f.sha then
   raise exception 'CV unavailable' using errcode='23514';
  end if;
  new.original_filename=f.name;
 end if;
 return new;
end $function$;
revoke all on function public.guard_portfolio_cv_library_reference() from public,anon,authenticated,service_role;
grant execute on function public.guard_portfolio_cv_library_reference() to service_role;
CREATE OR REPLACE FUNCTION public.guard_portfolio_cv_scope()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if tg_op='UPDATE' then
  if new.lead_id is distinct from old.lead_id or new.library_file_id is distinct from old.library_file_id or
   (old.retired_at is not null and new.retired_at is distinct from old.retired_at) then
   raise exception 'Assignment scope is immutable' using errcode='23514';
  end if;
 end if;
 return new;
end $function$;
revoke all on function public.guard_portfolio_cv_scope() from public,anon,authenticated,service_role;
grant execute on function public.guard_portfolio_cv_scope() to service_role;
CREATE TRIGGER cga_guard_file_lifetime BEFORE INSERT OR UPDATE ON public.portfolio_crm_files FOR EACH ROW EXECUTE FUNCTION cga_document_private.guard_file_lifetime();
CREATE TRIGGER guard_portfolio_cv_direct_write BEFORE INSERT OR DELETE OR UPDATE ON public.portfolio_cv_documents FOR EACH ROW EXECUTE FUNCTION guard_portfolio_cv_direct_write();
CREATE TRIGGER guard_portfolio_cv_library_reference BEFORE INSERT OR UPDATE ON public.portfolio_cv_documents FOR EACH ROW EXECUTE FUNCTION guard_portfolio_cv_library_reference();
CREATE TRIGGER guard_portfolio_cv_scope BEFORE UPDATE ON public.portfolio_cv_documents FOR EACH ROW EXECUTE FUNCTION guard_portfolio_cv_scope();
CREATE TRIGGER guard_portfolio_cv_lead_pointer BEFORE INSERT OR UPDATE OF cv_document_id ON public.portfolio_cv_leads FOR EACH ROW EXECUTE FUNCTION guard_portfolio_cv_lead_pointer();
