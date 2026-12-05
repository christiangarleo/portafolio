-- REVIEW ONLY. Apply with CRM, mail and Share candidates in controlled window.
-- Existing metadata and objects are permanent by default. No physical deletion in migration.
begin;
set local lock_timeout='3s';
set local statement_timeout='30s';
lock table public.portfolio_crm_files in access exclusive mode;
lock table public.portfolio_cv_documents in share row exclusive mode;
do $$begin
 if current_user<>'postgres' or not exists(select 1 from pg_namespace where nspname='cga_document_private') then raise exception 'Unexpected lifecycle baseline';end if;
 if exists(select 1 from public.portfolio_crm_files where library_kind is not null and library_kind not in ('general','personalizado')) then raise exception 'Unexpected catalog classification';end if;
end$$;
alter table public.portfolio_crm_files add column library_retention_days smallint,
 add column library_expires_at timestamptz;
alter table public.portfolio_crm_files drop constraint portfolio_crm_files_library_shape,
 add constraint portfolio_crm_files_library_shape check (
 (library_kind is null and library_title is null and not library_archived and library_retention_days is null and library_expires_at is null)
 or (library_kind is not null and library_kind in ('general','personalizado','otro') and
 (library_kind='otro' or mime='application/pdf') and not reusable and library_title is not null and
 char_length(btrim(library_title)) between 1 and 140 and library_title=btrim(library_title) and
 ((library_retention_days is null and library_expires_at is null) or
 (library_retention_days in (1,3,7,15,30) and library_retention_days is not null and library_expires_at is not null))));
create index portfolio_crm_files_expiry on public.portfolio_crm_files(library_expires_at) where library_expires_at is not null;
grant insert(library_retention_days) on public.portfolio_crm_files to authenticated;
-- Idempotent lease and tombstone; never retain original content, name or bearer token.
create table cga_document_private.file_cleanup(
 file_id uuid primary key, owner_id uuid, lease_id uuid, lease_until timestamptz,
 attempts integer not null default 0, completed_at timestamptz,
 constraint cga_cleanup_shape check ((completed_at is null and owner_id is not null and lease_id is not null and lease_until is not null)
 or (completed_at is not null and owner_id is null and lease_id is null and lease_until is null))
);
create table cga_document_private.cleanup_nonce(digest text primary key, expires_at timestamptz not null);
alter table cga_document_private.file_cleanup enable row level security;
alter table cga_document_private.cleanup_nonce enable row level security;
revoke all on cga_document_private.file_cleanup,cga_document_private.cleanup_nonce from public,anon,authenticated;
grant usage on schema cga_document_private to service_role;
grant select,insert,update,delete on cga_document_private.file_cleanup,cga_document_private.cleanup_nonce to service_role;
create function cga_document_private.guard_file_lifetime() returns trigger language plpgsql security definer set search_path='' as $$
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
end$$;
revoke all on function cga_document_private.guard_file_lifetime() from public,anon,authenticated;
create trigger cga_guard_file_lifetime before insert or update on public.portfolio_crm_files for each row execute function cga_document_private.guard_file_lifetime();
-- Time check is server-side even if the cleanup scheduler is down.
create policy "CGA temporary files deny expired read" on storage.objects as restrictive for select to authenticated using(
 bucket_id<>'cga-mail-files' or exists(select 1 from public.portfolio_crm_files f where f.user_id=(select auth.uid()) and objects.name=f.user_id::text||'/'||f.id::text and (f.library_expires_at is null or f.library_expires_at>now())));
create policy "CGA temporary files deny expired upload" on storage.objects as restrictive for insert to authenticated with check(
 bucket_id<>'cga-mail-files' or exists(select 1 from public.portfolio_crm_files f where f.user_id=(select auth.uid()) and objects.name=f.user_id::text||'/'||f.id::text and (f.library_expires_at is null or f.library_expires_at>now())));
create or replace function public.guard_portfolio_cv_library_reference() returns trigger language plpgsql security invoker set search_path='' as $$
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
end $$;
create or replace function cga_document_private.set_request_cv(p_lead uuid,p_file uuid,p_expected uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare l public.portfolio_cv_leads%rowtype; f public.portfolio_crm_files%rowtype; old_id uuid; assigned uuid; actor uuid;
begin
 actor:=cga_document_private.require_admin();
 select * into l from public.portfolio_cv_leads where id=p_lead for update;
 if not found then raise exception 'Request unavailable' using errcode='42501'; end if;
 old_id:=l.cv_document_id;
 if old_id is not null and not exists(select 1 from public.portfolio_cv_documents d join public.portfolio_crm_files source_file on source_file.id=d.library_file_id where d.id=old_id and d.lead_id=l.id and d.retired_at is null and source_file.user_id=actor) then raise exception 'Current assignment unavailable' using errcode='42501'; end if;
 if old_id is distinct from p_expected then raise exception 'Assignment changed; refresh' using errcode='40001'; end if;
 if p_file is not null then
  select * into f from public.portfolio_crm_files where id=p_file and user_id=actor and library_kind in ('general','personalizado') and library_expires_at is null and not library_archived and mime='application/pdf' and scan_status='clean' and scan_sha=sha;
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
end $$;
create or replace function cga_document_private.set_request_publication(p_lead uuid,p_expected uuid,p_hash text) returns timestamptz
language plpgsql security definer set search_path='' as $$
declare actor uuid; l public.portfolio_cv_leads%rowtype; d public.portfolio_cv_documents%rowtype; expiry timestamptz;
begin
 actor:=cga_document_private.require_admin();
 select * into l from public.portfolio_cv_leads where id=p_lead for update;
 if not found or p_expected is null or l.cv_document_id is distinct from p_expected then raise exception 'Assignment unavailable or changed' using errcode='42501'; end if;
 select * into d from public.portfolio_cv_documents where id=p_expected and lead_id=p_lead and retired_at is null for update;
 if not found or not exists(select 1 from public.portfolio_crm_files f where f.id=d.library_file_id and f.user_id=actor) then raise exception 'Assignment unavailable' using errcode='42501'; end if;
 if p_hash is not null then
  if p_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid grant' using errcode='22023'; end if;
  if not exists(select 1 from public.portfolio_crm_files f where f.id=d.library_file_id and f.user_id=actor and f.library_kind in ('general','personalizado') and f.library_expires_at is null and not f.library_archived and f.mime='application/pdf' and f.scan_status='clean' and f.scan_sha=f.sha) then raise exception 'CV unavailable' using errcode='42501'; end if;
  expiry:=now()+interval '7 days';
 elsif d.portal_token_hash is null then return null;
 end if;
 update public.portfolio_cv_documents set portal_token_hash=p_hash,portal_expires_at=expiry where id=d.id;
 insert into public.portfolio_cv_lead_activities(lead_id,event_type,details) values(l.id,case when p_hash is null then 'cv_revocado' else 'cv_publicado' end,jsonb_build_object('cv_id',d.id,'expires_at',expiry));
 return expiry;
end $$;
create or replace function public.resolve_portfolio_request_publication(p_hash text,p_ruc text) returns table(id uuid,company_name text,role_name text,portal_expires_at timestamptz,storage_path text,original_filename text,library_file_id uuid)
language sql stable security invoker set search_path='' as $$
 select d.id,d.company_name,d.role_name,d.portal_expires_at,d.storage_path,d.original_filename,d.library_file_id
 from public.portfolio_cv_documents d join public.portfolio_cv_leads l on l.id=d.lead_id and l.cv_document_id=d.id
 join public.portfolio_crm_files f on f.id=d.library_file_id
 where p_hash ~ '^[0-9a-f]{64}$' and d.portal_token_hash=p_hash and d.portal_expires_at>now()
 and d.retired_at is null and l.ruc=p_ruc and f.library_kind in ('general','personalizado') and f.library_expires_at is null and f.mime='application/pdf' and f.scan_status='clean' and f.scan_sha=f.sha
$$;
-- One-use scheduler nonce verified before a service-only claim. No long-lived secret returned.
create function public.cga_claim_expired_files(p_nonce text) returns table(file_id uuid,owner_id uuid,lease_id uuid)
language plpgsql security invoker set search_path='' as $$
begin
 if p_nonce is null or p_nonce !~ '^[a-f0-9]{64}$' then raise exception 'Cleanup unavailable' using errcode='42501';end if;
 delete from cga_document_private.cleanup_nonce n where n.digest=encode(sha256(convert_to(p_nonce,'UTF8')),'hex') and n.expires_at>clock_timestamp();
 if not found then raise exception 'Cleanup unavailable' using errcode='42501';end if;
 return query
 with due as (
  select f.id,f.user_id from public.portfolio_crm_files f
  left join cga_document_private.file_cleanup t on t.file_id=f.id
  where f.library_kind is not null and f.library_expires_at<=clock_timestamp()
   and (t.file_id is null or (t.completed_at is null and t.lease_until<=clock_timestamp()))
   and not exists(select 1 from public.portfolio_cv_documents d where d.library_file_id=f.id)
   and not exists(select 1 from public.portfolio_crm_inbound_attachments a where a.file_id=f.id)
   and not exists(select 1 from public.portfolio_crm_remote_scan_jobs j where j.source_file_id=f.id and j.state='leased' and j.due_at>clock_timestamp())
  order by f.library_expires_at,f.id limit 3 for update of f skip locked
 ), leased as (
  insert into cga_document_private.file_cleanup as t(file_id,owner_id,lease_id,lease_until,attempts)
   select due.id,due.user_id,gen_random_uuid(),clock_timestamp()+interval '5 minutes',1 from due
   on conflict on constraint file_cleanup_pkey do update set lease_id=excluded.lease_id,lease_until=excluded.lease_until,attempts=t.attempts+1
    where t.completed_at is null and t.lease_until<=clock_timestamp() and t.owner_id=excluded.owner_id
   returning t.file_id,t.owner_id,t.lease_id
 ) select leased.file_id,leased.owner_id,leased.lease_id from leased;
end$$;
revoke all on function public.cga_claim_expired_files(text) from public,anon,authenticated;
grant execute on function public.cga_claim_expired_files(text) to service_role;
create function public.cga_finish_expired_file(p_file uuid,p_lease uuid) returns boolean
language plpgsql security invoker set search_path='' as $$
declare job cga_document_private.file_cleanup%rowtype;
begin
 select * into job from cga_document_private.file_cleanup t where t.file_id=p_file and t.lease_id=p_lease and t.completed_at is null and t.lease_until>clock_timestamp() for update;
 if not found then return false;end if;
 if exists(select 1 from storage.objects o where o.bucket_id='cga-mail-files' and o.name=job.owner_id::text||'/'||p_file::text)
 or exists(select 1 from public.portfolio_cv_documents d where d.library_file_id=p_file)
 or exists(select 1 from public.portfolio_crm_inbound_attachments a where a.file_id=p_file)
 or exists(select 1 from public.portfolio_crm_remote_scan_jobs j where j.source_file_id=p_file and j.state='leased' and j.due_at>clock_timestamp()) then return false;end if;
 delete from public.portfolio_crm_files f where f.id=p_file and f.user_id=job.owner_id and f.library_expires_at<=clock_timestamp();
 if not found then return false;end if;
 update cga_document_private.file_cleanup t set completed_at=clock_timestamp(),owner_id=null,lease_id=null,lease_until=null where t.file_id=p_file;
 return true;
end$$;
revoke all on function public.cga_finish_expired_file(uuid,uuid) from public,anon,authenticated;
grant execute on function public.cga_finish_expired_file(uuid,uuid) to service_role;
create function cga_document_private.dispatch_expired_cleanup() returns void language plpgsql security invoker set search_path='' as $$
declare nonce text;
begin
 if current_user<>'postgres' then raise exception 'Cleanup dispatcher unavailable' using errcode='42501';end if;
 delete from cga_document_private.cleanup_nonce n where n.expires_at<=clock_timestamp();
 if not exists(select 1 from public.portfolio_crm_files f left join cga_document_private.file_cleanup t on t.file_id=f.id where f.library_expires_at<=clock_timestamp() and (t.file_id is null or (t.completed_at is null and t.lease_until<=clock_timestamp()))) then return;end if;
 nonce:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
 insert into cga_document_private.cleanup_nonce(digest,expires_at) values(encode(sha256(convert_to(nonce,'UTF8')),'hex'),clock_timestamp()+interval '2 minutes');
 perform net.http_post(url:='https://gprhevdotoykofrxbufv.supabase.co/functions/v1/portfolio-document-expiry',headers:=jsonb_build_object('Content-Type','application/json','X-CGA-Cleanup-Nonce',nonce),body:='{}'::jsonb,timeout_milliseconds:=120000);
end$$;
revoke all on function cga_document_private.dispatch_expired_cleanup() from public,anon,authenticated,service_role;
-- Cron is deliberately NOT scheduled here. Enable only after real provider acceptance.
commit;
