\set ON_ERROR_STOP on
insert into auth.users(id) values('00000000-0000-4000-8000-000000000001');
insert into public.portfolio_cv_admins(user_id,approved_email) values('00000000-0000-4000-8000-000000000001','admin@example.invalid');
insert into public.portfolio_crm_inbound(id,provider_email_id,sender,recipients,subject,body)
values('20000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000001','sender@example.invalid',array['hola@christianarleo.com'],'Synthetic','Original message');
insert into public.portfolio_crm_mail(id,actor_id,recipient,sender,subject,body,context,status)
values('30000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','recipient@example.invalid','hola@christianarleo.com','Synthetic','Original sent message','general','accepted');
insert into public.portfolio_crm_drafts(user_id,revision,payload)
values('00000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001','{"v":1,"sender":"hola@christianarleo.com","to":"draft@example.invalid","subject":"Synthetic draft","source":"Original draft","rich":false,"signature":"","reply":null,"attempt":null}'::jsonb);
insert into public.portfolio_crm_files(id,user_id,name,mime,size,sha)
values('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','fixture.pdf','application/pdf',100,repeat('a',64));
insert into public.portfolio_crm_inbound_attachments(inbound_id,provider_attachment_id,file_id)
values('20000000-0000-4000-8000-000000000001','synthetic-attachment','10000000-0000-4000-8000-000000000001');

-- Preserve an actual assignment graph, plus an expiring file and retired ID.
insert into public.portfolio_cv_leads(id,kind,company_name,ruc,contact_name,email,contact_preference,decision_status)
values('50000000-0000-4000-8000-000000000010','solicitud_cv','Synthetic company','SYN-001','Synthetic contact','linked@example.invalid','contactame','avanzar');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"email":"admin@example.invalid"}',false);
insert into public.portfolio_crm_files(id,user_id,name,mime,size,sha,scan_status,scanned_at,scanner_version,scan_sha,library_kind,library_title)
values('10000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','synthetic-cv.pdf','application/pdf',200,repeat('b',64),'clean',clock_timestamp(),'synthetic-scan',repeat('b',64),'personalizado','Synthetic CV');
insert into public.portfolio_cv_documents(id,company_name,ruc,original_filename,is_active,is_main,library_file_id,lead_id)
values('60000000-0000-4000-8000-000000000001','Synthetic company','SYN-001','synthetic-cv.pdf',false,false,'10000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000010');
update public.portfolio_cv_leads set cv_document_id='60000000-0000-4000-8000-000000000001' where id='50000000-0000-4000-8000-000000000010';
update public.portfolio_crm_mail set lead_id='50000000-0000-4000-8000-000000000010',in_reply_to='20000000-0000-4000-8000-000000000001' where id='30000000-0000-4000-8000-000000000001';
update public.portfolio_crm_inbound set lead_id='50000000-0000-4000-8000-000000000010',outbound_id='30000000-0000-4000-8000-000000000001' where id='20000000-0000-4000-8000-000000000001';
insert into public.portfolio_crm_files(id,user_id,name,mime,size,sha,library_kind,library_title,library_retention_days)
values('10000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000001','synthetic-expiring.pdf','application/pdf',100,repeat('d',64),'otro','Synthetic expiring',7);
insert into cga_document_private.file_cleanup(file_id,completed_at)
values('10000000-0000-4000-8000-000000000003',clock_timestamp());
-- Scheduler deliberately disabled in the offline rehearsal.
insert into public.portfolio_crm_schedule_control(id,enabled) values(true,false);
