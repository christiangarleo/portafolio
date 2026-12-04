-- REVIEW ONLY. Coordinated architectural cut; no direct production application.
-- Refuse to strand existing assignments if data changes before release.
begin;
lock table public.portfolio_cv_documents in access exclusive mode;
lock table public.portfolio_cv_leads in share row exclusive mode;
do $$begin
 if exists(select 1 from public.portfolio_cv_documents) or exists(select 1 from public.portfolio_cv_leads where cv_document_id is not null) then
  raise exception 'Existing assignments require an explicit migration plan';
 end if;
end$$;
alter table public.portfolio_cv_documents
 add column lead_id uuid not null references public.portfolio_cv_leads(id) on delete restrict,
 add column retired_at timestamptz,
 add constraint portfolio_cv_scoped_private check (library_file_id is not null and storage_path is null and not is_active and not is_main);
create unique index portfolio_cv_one_current_per_lead on public.portfolio_cv_documents(lead_id) where retired_at is null;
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
 if new.cv_document_id is not null and not exists(select 1 from public.portfolio_cv_documents d where d.id=new.cv_document_id and d.lead_id=new.id and d.retired_at is null) then
  raise exception 'CV does not belong to this request' using errcode='23514';
 end if;
 return new;
end $$;
revoke all on function public.guard_portfolio_cv_lead_pointer() from public,anon,authenticated;
create trigger guard_portfolio_cv_lead_pointer before insert or update of cv_document_id on public.portfolio_cv_leads for each row execute function public.guard_portfolio_cv_lead_pointer();
-- No security definer; caller must pass all existing admin and file-owner policies.
create function public.set_portfolio_request_cv(p_lead uuid,p_file uuid,p_expected uuid) returns uuid
language plpgsql security invoker set search_path='' as $$
declare l public.portfolio_cv_leads%rowtype; f public.portfolio_crm_files%rowtype; old_id uuid; assigned uuid;
begin
 select * into l from public.portfolio_cv_leads where id=p_lead for update;
 if not found then raise exception 'Request unavailable' using errcode='42501'; end if;
 old_id:=l.cv_document_id;
 if old_id is distinct from p_expected then raise exception 'Assignment changed; refresh' using errcode='40001'; end if;
 if p_file is not null then
  select * into f from public.portfolio_crm_files where id=p_file and user_id=(select auth.uid()) and library_kind is not null and not library_archived and mime='application/pdf' and scan_status='clean' and scan_sha=sha;
  if not found then raise exception 'CV unavailable' using errcode='42501'; end if;
  if exists(select 1 from public.portfolio_cv_documents where id=old_id and lead_id=l.id and library_file_id=p_file and retired_at is null) then return old_id; end if;
 elsif old_id is null then return null;
 end if;
 if old_id is not null then
  update public.portfolio_cv_documents set retired_at=now() where id=old_id and lead_id=l.id and retired_at is null;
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
revoke all on function public.set_portfolio_request_cv(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.set_portfolio_request_cv(uuid,uuid,uuid) to authenticated;
commit;
