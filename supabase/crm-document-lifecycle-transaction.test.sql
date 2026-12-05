
-- All metadata only, no real objects, no network, no dispatch.
do $$begin
 if exists(select 1 from public.portfolio_crm_files where id in ('c53f3700-3773-4a0d-8d3d-468bc911a001','c53f3700-3773-4a0d-8d3d-468bc911a002','c53f3700-3773-4a0d-8d3d-468bc911a003')) then raise exception 'fixture collision';end if;
 if (select count(*) from public.portfolio_cv_admins)<>1 then raise exception 'unexpected admin inventory';end if;
end$$;
do $$begin perform set_config('request.jwt.claim.sub','',true);perform set_config('request.jwt.claims',(select jsonb_build_object('sub',user_id,'email',approved_email,'role','authenticated')::text from public.portfolio_cv_admins),true);end$$;
set local role authenticated;
insert into public.portfolio_crm_files(id,user_id,name,mime,size,sha,library_kind,library_title,library_retention_days)
values ('c53f3700-3773-4a0d-8d3d-468bc911a001',auth.uid(),'qa-permanent.txt','text/plain',80,repeat('1',64),'otro','QA permanent',null),
('c53f3700-3773-4a0d-8d3d-468bc911a002',auth.uid(),'qa-temp.pdf','application/pdf',80,repeat('2',64),'otro','QA temporary',1),
('c53f3700-3773-4a0d-8d3d-468bc911a003',auth.uid(),'qa-temp-cv.pdf','application/pdf',80,repeat('3',64),'general','QA temporary CV',3);
do $$begin
 if (select library_expires_at is not null from public.portfolio_crm_files where id='c53f3700-3773-4a0d-8d3d-468bc911a001') then raise exception 'Permanent has expiry';end if;
 if not exists(select 1 from public.portfolio_crm_files where id='c53f3700-3773-4a0d-8d3d-468bc911a002' and library_expires_at>now()+interval '23 hours') then raise exception 'Server did not set expiry';end if;
 begin update public.portfolio_crm_files set library_expires_at=null where id='c53f3700-3773-4a0d-8d3d-468bc911a002';raise exception 'User could mutate expiry';exception when insufficient_privilege then null;end;
 begin perform public.cga_claim_expired_files(repeat('1',64));raise exception 'User could claim cleanup';exception when insufficient_privilege then null;end;
end$$;
reset role;
-- Simulate passage of time ONLY for synthetic rows within this rollback-only test.
alter table public.portfolio_crm_files disable trigger cga_guard_file_lifetime;
update public.portfolio_crm_files set library_expires_at=clock_timestamp()-interval '1 second' where id in ('c53f3700-3773-4a0d-8d3d-468bc911a002','c53f3700-3773-4a0d-8d3d-468bc911a003');
alter table public.portfolio_crm_files enable trigger cga_guard_file_lifetime;
insert into cga_document_private.cleanup_nonce values(encode(sha256(convert_to(repeat('4',64),'UTF8')),'hex'),clock_timestamp()+interval '2 minutes');
set local role service_role;
do $$declare j record; n int:=0;begin
 begin perform public.cga_claim_expired_files(repeat('5',64));raise exception 'Invalid nonce accepted';exception when insufficient_privilege then null;end;
 for j in select * from public.cga_claim_expired_files(repeat('4',64)) loop
  if j.file_id not in ('c53f3700-3773-4a0d-8d3d-468bc911a002','c53f3700-3773-4a0d-8d3d-468bc911a003') then raise exception 'Unrelated file claimed';end if;
  if public.cga_finish_expired_file(j.file_id,'00000000-0000-4000-8000-000000000099') then raise exception 'Wrong lease accepted';end if;
  if not public.cga_finish_expired_file(j.file_id,j.lease_id) then raise exception 'Failed metadata cleanup';end if;
  if public.cga_finish_expired_file(j.file_id,j.lease_id) then raise exception 'Completed lease reused';end if;
  n:=n+1;
 end loop;
 if n<>2 then raise exception 'Expected exactly two expired files';end if;
 begin perform public.cga_claim_expired_files(repeat('4',64));raise exception 'Nonce reused';exception when insufficient_privilege then null;end;
end$$;
reset role;
do $$begin
 if not exists(select 1 from public.portfolio_crm_files where id='c53f3700-3773-4a0d-8d3d-468bc911a001' and library_expires_at is null) then raise exception 'Permanent lost';end if;
 if exists(select 1 from public.portfolio_crm_files where id in ('c53f3700-3773-4a0d-8d3d-468bc911a002','c53f3700-3773-4a0d-8d3d-468bc911a003')) then raise exception 'Expired metadata survived';end if;
 if (select count(*) from cga_document_private.file_cleanup where completed_at is not null and owner_id is null)<>2 then raise exception 'Tombstone incomplete';end if;
end$$;
select 'PASS lifecycle SQL metadata, role, nonce, lease, permanent preservation (rollback-only; no Storage bytes)' as result;
