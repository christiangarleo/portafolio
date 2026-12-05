-- Only inside an explicit transaction after forward DDL, before COMMIT.
-- Metadata fixtures only, never real documents or mail; roll back every fixture.
savepoint cga_document_fixture;
do $$begin
 if (select count(*) from public.portfolio_cv_admins)<>1 then raise exception 'Expected one approved operator';end if;
 if exists(select 1 from public.portfolio_cv_leads where ruc in ('CGA-CUTOVER-FIXTURE-A','CGA-CUTOVER-FIXTURE-B')) then raise exception 'Fixture identifier collision';end if;
end$$;
insert into public.portfolio_cv_leads(id,kind,company_name,ruc,contact_name,email,position_or_project)
values ('b975839f-33de-4f3c-8db5-4d5108320a01','solicitud_cv','CGA QA A','CGA-CUTOVER-FIXTURE-A','QA fixture','fixture-a@example.invalid','QA'),
('b975839f-33de-4f3c-8db5-4d5108320a02','solicitud_cv','CGA QA B','CGA-CUTOVER-FIXTURE-B','QA fixture','fixture-b@example.invalid','QA');
insert into public.portfolio_crm_files(id,user_id,name,mime,size,sha,scan_status,scanned_at,scanner_version,scan_sha,library_kind,library_title)
select f.id::uuid,a.user_id,'cga-transaction-fixture.pdf','application/pdf',80,f.sha,'clean',now(),'transaction-only-fixture',f.sha,'general','Transaction-only fixture'
from public.portfolio_cv_admins a cross join (values
 ('b975839f-33de-4f3c-8db5-4d5108320b01',repeat('a',64)),
 ('b975839f-33de-4f3c-8db5-4d5108320b02',repeat('b',64))) f(id,sha);
do $$begin
 perform set_config('request.jwt.claim.sub','',true);
 perform set_config('request.jwt.claims',(select jsonb_build_object('sub',user_id,'email',approved_email,'role','authenticated')::text from public.portfolio_cv_admins),true);
end$$;
set local role authenticated;
do $$declare a uuid;b uuid;f uuid:='b975839f-33de-4f3c-8db5-4d5108320b01';l1 uuid:='b975839f-33de-4f3c-8db5-4d5108320a01';l2 uuid:='b975839f-33de-4f3c-8db5-4d5108320a02';begin
 a:=public.set_portfolio_request_cv(l1,f,null);
 b:=public.set_portfolio_request_cv(l2,f,null);
 if a is null or b is null or a=b then raise exception 'Assignment identity';end if;
 if public.set_portfolio_request_cv(l1,f,a) is distinct from a then raise exception 'Idempotence';end if;
 if exists(select 1 from public.portfolio_cv_documents where is_active or is_main or storage_path is not null) then raise exception 'Unexpected automatic publication';end if;
 perform public.set_portfolio_request_publication(l1,a,repeat('c',64));
 perform public.set_portfolio_request_publication(l2,b,repeat('d',64));
 begin perform public.set_portfolio_request_cv(l1,f,null);raise exception 'Stale assignment accepted';exception when serialization_failure then null;end;
 begin update public.portfolio_cv_leads set cv_document_id=b where id=l1;raise exception 'Cross-scope pointer accepted';exception when insufficient_privilege then null;end;
 begin perform public.assign_portfolio_library_cv(l1,f);raise exception 'Legacy RPC accepted';exception when insufficient_privilege then null;end;
 begin delete from public.portfolio_cv_documents where id=a;raise exception 'Direct deletion accepted';exception when insufficient_privilege then null;end;
 begin perform public.resolve_portfolio_request_publication(repeat('c',64),'CGA-CUTOVER-FIXTURE-A');raise exception 'Authenticated lookup accepted';exception when insufficient_privilege then null;end;
 begin insert into public.portfolio_cv_lead_activities(lead_id,event_type,details) values(l1,'cv_revocado','{}');raise exception 'Forged audit accepted';exception when insufficient_privilege then null;end;
end$$;
reset role;
set local role service_role;
do $$begin
 if (select count(*) from public.resolve_portfolio_request_publication(repeat('c',64),'CGA-CUTOVER-FIXTURE-A'))<>1 then raise exception 'Valid scoped token failed';end if;
 if exists(select 1 from public.resolve_portfolio_request_publication(repeat('c',64),'CGA-CUTOVER-FIXTURE-B')) then raise exception 'Cross-company token accepted';end if;
 if exists(select 1 from public.resolve_portfolio_request_publication(repeat('e',64),'CGA-CUTOVER-FIXTURE-A')) then raise exception 'Unknown token accepted';end if;
end$$;
reset role;
update public.portfolio_cv_documents set portal_expires_at=now()-interval '1 second' where portal_token_hash=repeat('d',64);
set local role service_role;
do $$begin
 if exists(select 1 from public.resolve_portfolio_request_publication(repeat('d',64),'CGA-CUTOVER-FIXTURE-B')) then raise exception 'Expired token accepted';end if;
end$$;
reset role;
set local role authenticated;
do $$declare l1 uuid:='b975839f-33de-4f3c-8db5-4d5108320a01';l2 uuid:='b975839f-33de-4f3c-8db5-4d5108320a02';old_id uuid;new_id uuid;b uuid;begin
 select cv_document_id into old_id from public.portfolio_cv_leads where id=l1;
 select cv_document_id into b from public.portfolio_cv_leads where id=l2;
 new_id:=public.set_portfolio_request_cv(l1,'b975839f-33de-4f3c-8db5-4d5108320b02',old_id);
 if new_id is null or new_id=old_id or not exists(select 1 from public.portfolio_cv_documents where id=old_id and retired_at is not null and portal_token_hash is null) then raise exception 'Replacement did not retire grant';end if;
 perform public.set_portfolio_request_publication(l1,new_id,repeat('f',64));
 perform public.set_portfolio_request_publication(l1,new_id,null);
 perform public.set_portfolio_request_publication(l2,b,null);
 perform public.set_portfolio_request_cv(l1,null,new_id);
 if exists(select 1 from public.portfolio_cv_leads where id=l1 and cv_document_id is not null) then raise exception 'Withdrawal failed';end if;
 if (select count(*) from public.portfolio_cv_lead_activities where lead_id in (l1,l2))<>9 then raise exception 'Audit event count mismatch';end if;
end$$;
reset role;
set local role service_role;
do $$begin
 if exists(select 1 from public.resolve_portfolio_request_publication(repeat('c',64),'CGA-CUTOVER-FIXTURE-A')) or exists(select 1 from public.resolve_portfolio_request_publication(repeat('f',64),'CGA-CUTOVER-FIXTURE-A')) or exists(select 1 from public.resolve_portfolio_request_publication(repeat('d',64),'CGA-CUTOVER-FIXTURE-B')) then raise exception 'Retired/revoked token accepted';end if;
end$$;
reset role;
rollback to savepoint cga_document_fixture;
release savepoint cga_document_fixture;
do $$begin
 if exists(select 1 from public.portfolio_cv_documents) or exists(select 1 from public.portfolio_cv_leads where ruc in ('CGA-CUTOVER-FIXTURE-A','CGA-CUTOVER-FIXTURE-B')) or exists(select 1 from public.portfolio_crm_files where id in ('b975839f-33de-4f3c-8db5-4d5108320b01','b975839f-33de-4f3c-8db5-4d5108320b02')) then raise exception 'Transactional fixture cleanup failed';end if;
end$$;
