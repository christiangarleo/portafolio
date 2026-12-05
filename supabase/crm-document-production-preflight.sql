-- Include immediately after BEGIN of the reviewed forward migration.
set local lock_timeout='3s';
set local statement_timeout='30s';
lock table public.portfolio_cv_documents in access exclusive mode;
lock table public.portfolio_cv_leads in share row exclusive mode;
lock table storage.objects in share row exclusive mode;
do $$begin
 if current_user<>'postgres' or exists(select 1 from pg_namespace where nspname='cga_document_private') then raise exception 'Unexpected migration authority or existing schema';end if;
 if (select count(*) from public.portfolio_cv_documents)<>0 or exists(select 1 from public.portfolio_cv_leads where cv_document_id is not null) or exists(select 1 from storage.objects where bucket_id='cv-personalizados') then raise exception 'Legacy inventory changed';end if;
 if (select count(*) from public.portfolio_crm_files)<>15 or (select count(*) from storage.objects where bucket_id='cga-mail-files')<>15 or (select count(*) from public.portfolio_crm_files where library_kind in ('general','personalizado') and not library_archived and mime='application/pdf' and scan_status='clean' and scan_sha=sha)<>4 then raise exception 'Canonical inventory changed';end if;
 if (select array_agg(x::text order by x::text) from unnest((select relacl from pg_class where oid='public.portfolio_cv_documents'::regclass)) x) is distinct from array['authenticated=arwdDxtm/postgres','postgres=arwdDxtm/postgres','service_role=arwdDxtm/postgres']::text[] then raise exception 'Document ACL drift';end if;
 if (select array_agg(x::text order by x::text) from unnest((select proacl from pg_proc where oid='public.assign_portfolio_library_cv(uuid,uuid)'::regprocedure)) x) is distinct from array['authenticated=X/postgres','postgres=X/postgres','service_role=X/postgres']::text[] then raise exception 'RPC ACL drift';end if;
end$$;
