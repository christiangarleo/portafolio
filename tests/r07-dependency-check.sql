\set ON_ERROR_STOP on
begin;
do $$
declare n integer;
begin
 select count(*) into n from pg_trigger where not tgisinternal and tgenabled='O'
 and tgname in ('cga_guard_file_lifetime','guard_portfolio_cv_direct_write','guard_portfolio_cv_library_reference','guard_portfolio_cv_scope','guard_portfolio_cv_lead_pointer');
 if n<>5 then raise exception 'missing production dependency triggers';end if;
 if not exists(select 1 from public.portfolio_cv_leads l join public.portfolio_cv_documents d on d.id=l.cv_document_id and d.lead_id=l.id
 join public.portfolio_crm_files f on f.id=d.library_file_id join public.portfolio_crm_mail m on m.lead_id=l.id
 join public.portfolio_crm_inbound i on i.lead_id=l.id and i.outbound_id=m.id and m.in_reply_to=i.id
 join public.portfolio_crm_inbound_attachments a on a.inbound_id=i.id
 where l.id='50000000-0000-4000-8000-000000000010' and f.scan_status='clean' and f.scan_sha=f.sha)
 then raise exception 'assignment/mail graph broken';end if;
 if not exists(select 1 from public.portfolio_crm_files where id='10000000-0000-4000-8000-000000000004' and library_retention_days=7 and library_expires_at>clock_timestamp())
 then raise exception 'expiry lost';end if;
 begin
  update public.portfolio_crm_files set library_expires_at=null where id='10000000-0000-4000-8000-000000000004';
  raise exception 'file retention changed';
 exception when check_violation then null;end;
 begin
  insert into public.portfolio_crm_files(id,user_id,name,mime,size,sha)
  values('10000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001','retired.pdf','application/pdf',100,repeat('c',64));
  raise exception 'retired file resurrected';
 exception when check_violation then null;end;
 begin
  update public.portfolio_cv_documents set library_file_id='10000000-0000-4000-8000-000000000004' where id='60000000-0000-4000-8000-000000000001';
  raise exception 'CV source changed';
 exception when check_violation then null;end;
 begin
  insert into public.portfolio_cv_leads(id,kind,company_name,contact_name,email,cv_document_id)
  values('50000000-0000-4000-8000-000000000011','solicitud_cv','Other company','Other contact','other@example.invalid','60000000-0000-4000-8000-000000000001');
  raise exception 'cross-request pointer allowed';
 exception when check_violation then null;end;
 begin
  delete from public.portfolio_crm_files where id='10000000-0000-4000-8000-000000000002';
  raise exception 'referenced file deletion allowed';
 exception when foreign_key_violation then null;end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"email":"admin@example.invalid"}',true);
set role authenticated;
do $$begin
 if not exists(select 1 from public.portfolio_cv_documents where id='60000000-0000-4000-8000-000000000001') then raise exception 'owner read regression';end if;
 begin
  update public.portfolio_cv_documents set role_name='Unauthorised direct edit' where id='60000000-0000-4000-8000-000000000001';
  if found then raise exception 'direct assignment write allowed';end if;
 exception when insufficient_privilege then null;end;
end$$;
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000099',true);
select set_config('request.jwt.claims','{"email":"other@example.invalid"}',true);
set role authenticated;
do $$begin
 if exists(select 1 from public.portfolio_cv_documents) or exists(select 1 from public.portfolio_crm_files) or exists(select 1 from public.portfolio_crm_mail) then raise exception 'unapproved actor read allowed';end if;
end$$;
reset role;
rollback;
select 'PASS R07 dependency guards and assignment graph';
