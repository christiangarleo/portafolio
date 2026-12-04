-- REVIEW ONLY. One immutable PDF can support multiple explicit company assignments.
begin;
alter table public.portfolio_cv_documents
 add column library_file_id uuid references public.portfolio_crm_files(id) on delete restrict,
 alter column storage_path drop not null,
 add constraint portfolio_cv_documents_one_source check ((storage_path is not null) <> (library_file_id is not null));
create index portfolio_cv_documents_library_file on public.portfolio_cv_documents(library_file_id) where library_file_id is not null;
-- Existing admin policies remain; the restrictive policy additionally requires ownership of a referenced file.
create policy "CV reference owner ceiling" on public.portfolio_cv_documents as restrictive for all to authenticated
 using(library_file_id is null or exists(select 1 from public.portfolio_crm_files f where f.id=library_file_id and f.user_id=(select auth.uid()) and f.library_kind is not null))
 with check(library_file_id is null or exists(select 1 from public.portfolio_crm_files f where f.id=library_file_id and f.user_id=(select auth.uid()) and f.library_kind is not null));
create function public.guard_portfolio_cv_library_reference() returns trigger language plpgsql security invoker set search_path='' as $$
declare f public.portfolio_crm_files%rowtype;
begin
 if tg_op='UPDATE' then
  if new.library_file_id is distinct from old.library_file_id then raise exception 'CV source is immutable' using errcode='23514'; end if;
  if new.library_file_id is not null and new.original_filename is distinct from old.original_filename then raise exception 'CV filename is immutable' using errcode='23514'; end if;
 end if;
 if new.library_file_id is not null and (tg_op='INSERT' or (tg_op='UPDATE' and new.is_active and not old.is_active)) then
  select * into f from public.portfolio_crm_files where id=new.library_file_id;
  if not found or f.user_id is distinct from (select auth.uid()) or f.library_kind is null or f.library_archived or f.mime<>'application/pdf' or f.scan_status<>'clean' or f.scan_sha is distinct from f.sha then
   raise exception 'CV unavailable' using errcode='23514';
  end if;
  new.original_filename=f.name;
 end if;
 return new;
end $$;
revoke all on function public.guard_portfolio_cv_library_reference() from public,anon,authenticated;
create trigger guard_portfolio_cv_library_reference before insert or update on public.portfolio_cv_documents for each row execute function public.guard_portfolio_cv_library_reference();
-- Invoker/RLS, transaction and row lock: no orphan assignment on failed lead update.
create function public.assign_portfolio_library_cv(p_lead uuid,p_file uuid) returns uuid
language plpgsql security invoker set search_path='' as $$
declare l public.portfolio_cv_leads%rowtype; f public.portfolio_crm_files%rowtype; assigned uuid;
begin
 select * into l from public.portfolio_cv_leads where id=p_lead for update;
 if not found or l.ruc is null or btrim(l.ruc)='' then raise exception 'Lead unavailable' using errcode='42501'; end if;
 select * into f from public.portfolio_crm_files where id=p_file and user_id=(select auth.uid()) and library_kind is not null and not library_archived and mime='application/pdf' and scan_status='clean' and scan_sha=sha;
 if not found then raise exception 'CV unavailable' using errcode='42501'; end if;
 select id into assigned from public.portfolio_cv_documents where id=l.cv_document_id and library_file_id=p_file and ruc=l.ruc and is_active and (expires_at is null or expires_at>now());
 if found then return assigned; end if;
 insert into public.portfolio_cv_documents(company_name,ruc,role_name,original_filename,library_file_id,is_active,is_main,application_status)
 values(l.company_name,l.ruc,coalesce(nullif(btrim(l.position_or_project),''),'CV personalizado'),f.name,f.id,true,not exists(select 1 from public.portfolio_cv_documents where ruc=l.ruc and is_main),'preparado')
 returning id into assigned;
 update public.portfolio_cv_leads set cv_document_id=assigned where id=l.id;
 if not found then raise exception 'Lead update failed' using errcode='42501'; end if;
 return assigned;
end $$;
revoke all on function public.assign_portfolio_library_cv(uuid,uuid) from public,anon,authenticated;
grant execute on function public.assign_portfolio_library_cv(uuid,uuid) to authenticated;
commit;
