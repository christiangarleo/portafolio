\set ON_ERROR_STOP on
-- Disposable fixture only; production migration refuses nonempty historical assignments.
update public.portfolio_cv_leads set cv_document_id=null;
delete from public.portfolio_cv_documents;
create table public.portfolio_cv_lead_activities(id uuid primary key default gen_random_uuid(),lead_id uuid not null references public.portfolio_cv_leads(id),actor_user_id uuid not null default auth.uid(),event_type text not null,details jsonb not null);
alter table public.portfolio_cv_lead_activities enable row level security;
grant insert,select on public.portfolio_cv_lead_activities to authenticated;
create policy fixture_activity on public.portfolio_cv_lead_activities to authenticated using(actor_user_id=auth.uid()) with check(actor_user_id=auth.uid());
-- Simulate an older permissive upload policy; the cut must override it.
insert into storage.buckets(id,name,public) values('cv-personalizados','cv-personalizados',false);
create policy fixture_legacy_upload on storage.objects for insert to authenticated with check(bucket_id='cv-personalizados');
\ir crm-document-architecture.review.sql
set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","email":"a@example.invalid"}',false);
do $$begin
 begin insert into storage.objects(bucket_id,name) values('cv-personalizados','qa-old.pdf');raise exception 'legacy storage write accepted';exception when insufficient_privilege then null;end;
end$$;
insert into public.portfolio_crm_files(id,user_id,name,mime,size,sha,library_kind,library_title)
values('00000000-0000-4000-8000-000000000025','00000000-0000-4000-8000-000000000001','other.pdf','application/pdf',80,repeat('f',64),'general','Other');
reset role;
set role service_role;
update public.portfolio_crm_files set scan_status='clean',scanned_at=now(),scanner_version='fixture',scan_sha=sha where id='00000000-0000-4000-8000-000000000025';
reset role;
set role authenticated;
do $$declare a uuid;b uuid;c uuid;f uuid:='00000000-0000-4000-8000-000000000021';g uuid:='00000000-0000-4000-8000-000000000025';l1 uuid:='00000000-0000-4000-8000-000000000031';l2 uuid:='00000000-0000-4000-8000-000000000032';begin
 a:=public.set_portfolio_request_cv(l1,f,null);
 b:=public.set_portfolio_request_cv(l2,f,null);
 if a=b then raise exception 'scope conflated';end if;
 if exists(select 1 from public.portfolio_cv_documents where is_active or is_main or storage_path is not null) then raise exception 'automatic publication';end if;
 if public.set_portfolio_request_publication(l1,a,repeat('a',64))<=now() then raise exception 'publication expiry';end if;
 if not exists(select 1 from public.portfolio_cv_documents where id=a and portal_token_hash=repeat('a',64)) then raise exception 'grant not saved';end if;
 begin perform public.resolve_portfolio_request_publication(repeat('a',64),'QA-A');raise exception 'client grant lookup';exception when insufficient_privilege then null;end;
 if public.set_portfolio_request_cv(l1,f,a)<>a then raise exception 'not idempotent';end if;
 begin perform public.set_portfolio_request_cv(l1,g,null);raise exception 'stale update accepted';exception when serialization_failure then null;end;
 begin update public.portfolio_cv_leads set cv_document_id=b where id=l1;raise exception 'cross-request pointer accepted';exception when insufficient_privilege then null;end;
 begin update public.portfolio_cv_leads set cv_document_id=null where id=l1;raise exception 'direct unlink accepted';exception when insufficient_privilege then null;end;
 begin delete from public.portfolio_cv_documents where id=a;raise exception 'direct deletion accepted';exception when insufficient_privilege then null;end;
 begin insert into public.portfolio_cv_lead_activities(lead_id,event_type,details) values(l1,'cv_retirado','{}');raise exception 'spoofed audit accepted';exception when insufficient_privilege then null;end;
 c:=public.set_portfolio_request_cv(l1,g,a);
 if exists(select 1 from public.portfolio_cv_documents where id=a and portal_token_hash is not null) then raise exception 'replacement retained grant';end if;
 if c=a or not exists(select 1 from public.portfolio_cv_documents where id=a and retired_at is not null) then raise exception 'replacement did not retire previous scope';end if;
 if not exists(select 1 from public.portfolio_cv_documents where id=b and retired_at is null) then raise exception 'other request changed';end if;
 if public.set_portfolio_request_cv(l1,null,c) is not null then raise exception 'withdrawal result';end if;
 if exists(select 1 from public.portfolio_cv_leads where id=l1 and cv_document_id is not null) then raise exception 'withdrawal pointer';end if;
 if not exists(select 1 from public.portfolio_crm_files where id=f) then raise exception 'source deleted';end if;
 if (select count(*) from public.portfolio_cv_lead_activities)<>5 then raise exception 'audit not atomic';end if;
 begin update public.portfolio_cv_documents set is_active=true where id=b;raise exception 'RUC publication accepted';exception when insufficient_privilege then null;end;
 begin perform public.assign_portfolio_library_cv(l1,f);raise exception 'legacy RPC still callable';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","email":"b@example.invalid"}',false);
do $$begin
 begin perform public.set_portfolio_request_cv('00000000-0000-4000-8000-000000000032',null,(select cv_document_id from public.portfolio_cv_leads where id='00000000-0000-4000-8000-000000000032'));raise exception 'other owner withdrawal accepted';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","email":"wrong@example.invalid"}',false);
do $$begin
 begin perform public.set_portfolio_request_cv('00000000-0000-4000-8000-000000000031',null,null);raise exception 'mismatched admin accepted';exception when insufficient_privilege then null;end;
end$$;
reset role;
grant select on public.portfolio_cv_documents,public.portfolio_cv_leads to service_role;
set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","email":"a@example.invalid"}',false);
select public.set_portfolio_request_publication('00000000-0000-4000-8000-000000000032',(select cv_document_id from public.portfolio_cv_leads where id='00000000-0000-4000-8000-000000000032'),repeat('b',64));
reset role;
set role service_role;
do $$begin
 if (select count(*) from public.resolve_portfolio_request_publication(repeat('b',64),'QA-B'))<>1 then raise exception 'valid scoped grant missing';end if;
 if exists(select 1 from public.resolve_portfolio_request_publication(repeat('b',64),'QA-A')) then raise exception 'cross company token accepted';end if;
 if exists(select 1 from public.resolve_portfolio_request_publication(repeat('a',64),'QA-A')) then raise exception 'retired token accepted';end if;
end$$;
reset role;
set role authenticated;
select public.set_portfolio_request_publication('00000000-0000-4000-8000-000000000032',(select cv_document_id from public.portfolio_cv_leads where id='00000000-0000-4000-8000-000000000032'),null);
reset role;
set role service_role;
do $$begin if exists(select 1 from public.resolve_portfolio_request_publication(repeat('b',64),'QA-B')) then raise exception 'revoked token accepted';end if;end$$;
reset role;
set role anon;
do $$begin
 begin perform public.set_portfolio_request_cv(null,null,null);raise exception 'anonymous RPC';exception when insufficient_privilege then null;end;
end$$;
reset role;
select 'PASS private assignment, idempotence, stale guard, replacement, withdrawal, isolation and audit' result;
