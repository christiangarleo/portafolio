-- REVIEW ONLY: pre-use recovery, not a general downgrade.
-- Only after explicit operator approval, with administrative writes frozen,
-- no new Share references, no new assignments/history, and compatible frontend/Edge.
-- Never invoke after real use. Restores historical ACL, not a security upgrade.
begin;
set local lock_timeout='3s';
set local statement_timeout='30s';
lock table public.portfolio_cv_documents in access exclusive mode;
lock table public.portfolio_cv_leads in share row exclusive mode;
lock table storage.objects in share row exclusive mode;
do $$begin
 if current_user<>'postgres' then raise exception 'Unexpected rollback authority';end if;
 if exists(select 1 from public.portfolio_cv_documents) or exists(select 1 from public.portfolio_cv_leads where cv_document_id is not null) or exists(select 1 from storage.objects where bucket_id='cv-personalizados') then
  raise exception 'Rollback refused: data boundary crossed';
 end if;
 if (select count(*) from pg_attribute where attrelid='public.portfolio_cv_documents'::regclass and attacl is not null)<>0 then
  raise exception 'Unexpected column ACL drift';
 end if;
 if (select array_agg(x::text order by x::text) from unnest((select relacl from pg_class where oid='public.portfolio_cv_documents'::regclass)) x) is distinct from
  array['authenticated=rxtm/postgres','postgres=arwdDxtm/postgres','service_role=arwdDxtm/postgres']::text[] then
  raise exception 'Unexpected document ACL drift';
 end if;
 if (select array_agg(x::text order by x::text) from unnest((select proacl from pg_proc where oid='public.assign_portfolio_library_cv(uuid,uuid)'::regprocedure)) x) is distinct from
  array['postgres=X/postgres','service_role=X/postgres']::text[] then
  raise exception 'Unexpected legacy RPC ACL drift';
 end if;
end$$;
drop trigger guard_portfolio_cv_audit_event on public.portfolio_cv_lead_activities;
drop trigger guard_portfolio_cv_direct_write on public.portfolio_cv_documents;
drop trigger guard_portfolio_cv_lead_pointer on public.portfolio_cv_leads;
drop trigger guard_portfolio_cv_scope on public.portfolio_cv_documents;
drop function public.guard_portfolio_cv_audit_event();
drop function public.guard_portfolio_cv_direct_write();
drop function public.guard_portfolio_cv_lead_pointer();
drop function public.guard_portfolio_cv_scope();
drop function public.resolve_portfolio_request_publication(text,text);
drop function public.set_portfolio_request_publication(uuid,uuid,text);
drop function public.set_portfolio_request_cv(uuid,uuid,uuid);
drop function cga_document_private.set_request_publication(uuid,uuid,text);
drop function cga_document_private.set_request_cv(uuid,uuid,uuid);
drop function cga_document_private.require_admin();
drop schema cga_document_private restrict;
drop index public.portfolio_cv_one_current_per_lead;
drop index public.portfolio_cv_portal_token_unique;
alter table public.portfolio_cv_documents
 drop constraint portfolio_cv_scoped_private,
 drop constraint portfolio_cv_portal_grant_shape,
 drop column portal_expires_at,
 drop column portal_token_hash,
 drop column retired_at,
 drop column lead_id;
drop policy "CGA legacy CV insert blocked" on storage.objects;
drop policy "CGA legacy CV update blocked" on storage.objects;
drop policy "CGA legacy CV delete blocked" on storage.objects;
grant insert,update,delete,truncate on public.portfolio_cv_documents to authenticated;
grant execute on function public.assign_portfolio_library_cv(uuid,uuid) to authenticated;
do $$begin
 if (select array_agg(x::text order by x::text) from unnest((select relacl from pg_class where oid='public.portfolio_cv_documents'::regclass)) x) is distinct from
  array['authenticated=arwdDxtm/postgres','postgres=arwdDxtm/postgres','service_role=arwdDxtm/postgres']::text[] then
  raise exception 'Restored document ACL differs from baseline';
 end if;
 if (select array_agg(x::text order by x::text) from unnest((select proacl from pg_proc where oid='public.assign_portfolio_library_cv(uuid,uuid)'::regprocedure)) x) is distinct from
  array['authenticated=X/postgres','postgres=X/postgres','service_role=X/postgres']::text[] then
  raise exception 'Restored legacy RPC ACL differs from baseline';
 end if;
end$$;
commit;
