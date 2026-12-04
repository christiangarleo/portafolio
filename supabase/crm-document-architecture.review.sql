-- REVIEW ONLY. Coordinated architectural cut; no direct production application.
-- Refuse to strand existing assignments if data changes before release.
begin;
create schema cga_document_private;
revoke all on schema cga_document_private from public,anon,authenticated;
grant usage on schema cga_document_private to authenticated;
lock table public.portfolio_cv_documents in access exclusive mode;
lock table public.portfolio_cv_leads in share row exclusive mode;
lock table storage.objects in share row exclusive mode;
do $$begin
 if exists(select 1 from public.portfolio_cv_documents) or exists(select 1 from public.portfolio_cv_leads where cv_document_id is not null) or exists(select 1 from storage.objects where bucket_id='cv-personalizados') then
  raise exception 'Existing assignments require an explicit migration plan';
 end if;
end$$;
alter table public.portfolio_cv_documents
 add column lead_id uuid not null references public.portfolio_cv_leads(id) on delete restrict,
 add column retired_at timestamptz,
 add column portal_token_hash text,
 add column portal_expires_at timestamptz,
 add constraint portfolio_cv_portal_grant_shape check ((portal_token_hash is null and portal_expires_at is null) or (portal_token_hash is not null and portal_token_hash ~ '^[0-9a-f]{64}$' and portal_expires_at is not null)),
 add constraint portfolio_cv_scoped_private check (library_file_id is not null and storage_path is null and not is_active and not is_main);
create unique index portfolio_cv_portal_token_unique on public.portfolio_cv_documents(portal_token_hash) where portal_token_hash is not null;
create unique index portfolio_cv_one_current_per_lead on public.portfolio_cv_documents(lead_id) where retired_at is null;
-- Keep the empty historical bucket for reversibility; deny browser writes even through cached UI.
create policy "CGA legacy CV insert blocked" on storage.objects as restrictive for insert to authenticated,anon with check(bucket_id<>'cv-personalizados');
create policy "CGA legacy CV update blocked" on storage.objects as restrictive for update to authenticated,anon using(bucket_id<>'cv-personalizados') with check(bucket_id<>'cv-personalizados');
create policy "CGA legacy CV delete blocked" on storage.objects as restrictive for delete to authenticated,anon using(bucket_id<>'cv-personalizados');
-- Old public-by-RUC path cannot publish a scoped row, including through cached UI.
revoke execute on function public.assign_portfolio_library_cv(uuid,uuid) from authenticated,public,anon;
create function public.guard_portfolio_cv_scope() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='UPDATE' then
  if new.lead_id is distinct from old.lead_id or new.library_file_id is distinct from old.library_file_id or
   (old.retired_at is not null and new.retired_at is distinct from old.retired_at) then
   raise exception 'Assignment scope is immutable' using errcode='23514';
  end if;
 end if;
 return new;
end $$;
revoke all on function public.guard_portfolio_cv_scope() from public,anon,authenticated;
create trigger guard_portfolio_cv_scope before update on public.portfolio_cv_documents for each row execute function public.guard_portfolio_cv_scope();
create function public.guard_portfolio_cv_lead_pointer() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if current_user in ('authenticated','anon') and ((tg_op='INSERT' and new.cv_document_id is not null) or (tg_op='UPDATE' and new.cv_document_id is distinct from old.cv_document_id)) then
  raise exception 'Assignment changes require the RPC' using errcode='42501';
 end if;
 if new.cv_document_id is not null and not exists(select 1 from public.portfolio_cv_documents d where d.id=new.cv_document_id and d.lead_id=new.id and d.retired_at is null) then
  raise exception 'CV does not belong to this request' using errcode='23514';
 end if;
 return new;
end $$;
revoke all on function public.guard_portfolio_cv_lead_pointer() from public,anon,authenticated;
create trigger guard_portfolio_cv_lead_pointer before insert or update of cv_document_id on public.portfolio_cv_leads for each row execute function public.guard_portfolio_cv_lead_pointer();
-- Private definer has explicit authorization; public RPC is invoker and never accepts an actor.
revoke insert,update,delete,truncate on public.portfolio_cv_documents from public,anon,authenticated;
create function cga_document_private.require_admin() returns uuid
language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid();
begin
 if actor is null or not exists(select 1 from public.portfolio_cv_admins a where a.user_id=actor and lower(a.approved_email)=lower(auth.jwt()->>'email')) then
  raise exception 'Admin unavailable' using errcode='42501';
 end if;
 return actor;
end $$;
revoke all on function cga_document_private.require_admin() from public,anon,authenticated;
create function cga_document_private.set_request_cv(p_lead uuid,p_file uuid,p_expected uuid) returns uuid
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
  select * into f from public.portfolio_crm_files where id=p_file and user_id=actor and library_kind is not null and not library_archived and mime='application/pdf' and scan_status='clean' and scan_sha=sha;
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
revoke all on function cga_document_private.set_request_cv(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function cga_document_private.set_request_cv(uuid,uuid,uuid) to authenticated;
create function public.set_portfolio_request_cv(p_lead uuid,p_file uuid,p_expected uuid) returns uuid
language sql security invoker set search_path='' as $$select cga_document_private.set_request_cv(p_lead,p_file,p_expected)$$;
revoke all on function public.set_portfolio_request_cv(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.set_portfolio_request_cv(uuid,uuid,uuid) to authenticated;
-- Deny bypass even if a column-level grant survived; privileged RPC is the sole browser path.
create function public.guard_portfolio_cv_direct_write() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if current_user in ('authenticated','anon') then raise exception 'Assignment changes require RPC' using errcode='42501'; end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
revoke all on function public.guard_portfolio_cv_direct_write() from public,anon,authenticated;
create trigger guard_portfolio_cv_direct_write before insert or update or delete on public.portfolio_cv_documents for each row execute function public.guard_portfolio_cv_direct_write();
create function public.guard_portfolio_cv_audit_event() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if current_user in ('authenticated','anon') and new.event_type in ('cv_asociado','cv_reemplazado','cv_retirado','cv_publicado','cv_revocado') then
  raise exception 'Reserved assignment audit event' using errcode='42501';
 end if;
 return new;
end $$;
revoke all on function public.guard_portfolio_cv_audit_event() from public,anon,authenticated;
create trigger guard_portfolio_cv_audit_event before insert on public.portfolio_cv_lead_activities for each row execute function public.guard_portfolio_cv_audit_event();
-- Publication is an explicit independent capability, one revocable grant per current assignment.
create function cga_document_private.set_request_publication(p_lead uuid,p_expected uuid,p_hash text) returns timestamptz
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
  if not exists(select 1 from public.portfolio_crm_files f where f.id=d.library_file_id and f.user_id=actor and f.library_kind is not null and not f.library_archived and f.mime='application/pdf' and f.scan_status='clean' and f.scan_sha=f.sha) then raise exception 'CV unavailable' using errcode='42501'; end if;
  expiry:=now()+interval '7 days';
 elsif d.portal_token_hash is null then return null;
 end if;
 update public.portfolio_cv_documents set portal_token_hash=p_hash,portal_expires_at=expiry where id=d.id;
 insert into public.portfolio_cv_lead_activities(lead_id,event_type,details) values(l.id,case when p_hash is null then 'cv_revocado' else 'cv_publicado' end,jsonb_build_object('cv_id',d.id,'expires_at',expiry));
 return expiry;
end $$;
revoke all on function cga_document_private.set_request_publication(uuid,uuid,text) from public,anon,authenticated;
grant execute on function cga_document_private.set_request_publication(uuid,uuid,text) to authenticated;
create function public.set_portfolio_request_publication(p_lead uuid,p_expected uuid,p_hash text) returns timestamptz
language sql security invoker set search_path='' as $$select cga_document_private.set_request_publication(p_lead,p_expected,p_hash)$$;
revoke all on function public.set_portfolio_request_publication(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.set_portfolio_request_publication(uuid,uuid,text) to authenticated;
-- Service-only lookup. Never return token hash or private contact information.
create function public.resolve_portfolio_request_publication(p_hash text,p_ruc text) returns table(id uuid,company_name text,role_name text,portal_expires_at timestamptz,storage_path text,original_filename text,library_file_id uuid)
language sql stable security invoker set search_path='' as $$
 select d.id,d.company_name,d.role_name,d.portal_expires_at,d.storage_path,d.original_filename,d.library_file_id
 from public.portfolio_cv_documents d join public.portfolio_cv_leads l on l.id=d.lead_id and l.cv_document_id=d.id
 join public.portfolio_crm_files f on f.id=d.library_file_id
 where p_hash ~ '^[0-9a-f]{64}$' and d.portal_token_hash=p_hash and d.portal_expires_at>now()
 and d.retired_at is null and l.ruc=p_ruc and f.library_kind is not null and f.mime='application/pdf' and f.scan_status='clean' and f.scan_sha=f.sha
$$;
revoke all on function public.resolve_portfolio_request_publication(text,text) from public,anon,authenticated;
grant execute on function public.resolve_portfolio_request_publication(text,text) to service_role;
commit;
