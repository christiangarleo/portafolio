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
