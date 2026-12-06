\set ON_ERROR_STOP on
do $$begin
 if to_regclass('public.portfolio_crm_mail_categories') is null then raise exception 'missing private mail category catalog';end if;
 if to_regclass('public.portfolio_crm_inbound_category_links') is null or to_regclass('public.portfolio_crm_outbound_category_links') is null then raise exception 'missing many-to-many message categories';end if;
 if to_regclass('public.portfolio_crm_file_preferences') is null then raise exception 'missing private file preferences';end if;
 if to_regclass('public.portfolio_crm_mail_purge_audit') is null then raise exception 'missing minimal purge audit';end if;
 if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='portfolio_crm_inbound' and column_name='deleted_at') then raise exception 'inbound soft delete missing';end if;
 if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='portfolio_crm_mail' and column_name='starred_at') then raise exception 'outbound star state missing';end if;
end$$;
insert into public.portfolio_cv_admins values
 ('00000000-0000-4000-8000-000000000001','admin1@example.invalid'),
 ('00000000-0000-4000-8000-000000000002','admin2@example.invalid');
insert into public.portfolio_crm_files(id,user_id,name,mime,size,sha,scan_status,scan_sha) values
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','attachment.pdf','application/pdf',100,'sha-1','clean','sha-1'),
 ('10000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000002','other.pdf','application/pdf',100,'sha-2','clean','sha-2'),
 ('10000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001','old-attachment.pdf','application/pdf',100,'sha-3','clean','sha-3');
insert into public.portfolio_crm_inbound(id,provider_email_id,sender,recipients,subject,body) values
 ('20000000-0000-4000-8000-000000000001','provider-1','sender@example.invalid',array['hola@christianarleo.com'],'Inbound','Original body');
insert into public.portfolio_crm_mail(id,actor_id,recipient,sender,subject,body,context,status) values
 ('30000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','recipient@example.invalid','hola@christianarleo.com','Outbound','Original body','general','accepted');
insert into public.portfolio_crm_inbound_attachments values
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"email":"admin1@example.invalid"}',false);
set role authenticated;
do $$begin
 if (select count(*) from public.portfolio_crm_mail_categories)<>11 then raise exception 'expected 11 approved categories';end if;
 if has_column_privilege('authenticated','public.portfolio_crm_mail','body','UPDATE') then raise exception 'authenticated can edit outbound body';end if;
 if has_column_privilege('authenticated','public.portfolio_crm_mail','deleted_at','UPDATE') is not true then raise exception 'approved admin cannot trash outbound mail';end if;
 if has_table_privilege('authenticated','public.portfolio_crm_mail','DELETE') then raise exception 'authenticated can hard delete outbound mail';end if;
end$$;
insert into public.portfolio_crm_inbound_category_links(inbound_id,category_id) values('20000000-0000-4000-8000-000000000001','general');
insert into public.portfolio_crm_outbound_category_links(outbound_id,category_id) values('30000000-0000-4000-8000-000000000001','clientes');
insert into public.portfolio_crm_file_preferences(user_id,file_id,favorite,tags,last_used_at) values
 ('00000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',true,array['marketing','propuestas'],now());
update public.portfolio_crm_inbound set read_at=now(),archived_at=now(),starred_at=now() where id='20000000-0000-4000-8000-000000000001';
update public.portfolio_crm_mail set archived_at=now(),deleted_at=now(),deleted_by=auth.uid() where id='30000000-0000-4000-8000-000000000001';
do $$begin
 begin
  insert into public.portfolio_crm_file_preferences(user_id,file_id,tags) values(auth.uid(),'10000000-0000-4000-8000-000000000003',array['one,two']);
  raise exception 'invalid file tag accepted';
 exception when check_violation then null;end;
 begin
  insert into public.portfolio_crm_inbound_category_links(inbound_id,category_id) values('20000000-0000-4000-8000-000000000001','not-approved');
  raise exception 'invalid category accepted';
 exception when foreign_key_violation then null;end;
end$$;
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
select set_config('request.jwt.claims','{"email":"admin2@example.invalid"}',false);
set role authenticated;
do $$begin
 if (select count(*) from public.portfolio_crm_file_preferences)<>0 then raise exception 'file preferences leaked between admins';end if;
end$$;
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
select set_config('request.jwt.claims','{"email":"not-admin@example.invalid"}',false);
set role authenticated;
do $$begin
 if (select count(*) from public.portfolio_crm_inbound)<>0 then raise exception 'inbound visible to non-admin';end if;
 if (select count(*) from public.portfolio_crm_mail_categories)<>0 then raise exception 'categories visible to non-admin';end if;
end$$;
reset role;
do $$begin
 if has_table_privilege('anon','public.portfolio_crm_file_preferences','SELECT') then raise exception 'anon can read file preferences';end if;
 if has_function_privilege('authenticated','cga_mail_private.purge_expired_trash(integer)','EXECUTE') then raise exception 'authenticated can purge';end if;
 if (select count(*) from cron.job where jobname='cga-crm-mail-trash-purge' and schedule='0 * * * *')<>1 then raise exception 'trash retention cron missing or duplicated';end if;
end$$;
-- Seed retention cases. Only 8-day trashed, final outbound and inbound messages may purge.
insert into public.portfolio_crm_inbound(id,provider_email_id,sender,recipients,subject,body,deleted_at,deleted_by) values
 ('20000000-0000-4000-8000-000000000010','provider-old','old@example.invalid','{}','Old trash','body',now()-interval '8 days','00000000-0000-4000-8000-000000000001'),
 ('20000000-0000-4000-8000-000000000011','provider-recent','recent@example.invalid','{}','Recent trash','body',now()-interval '6 days','00000000-0000-4000-8000-000000000001');
insert into public.portfolio_crm_mail(id,actor_id,recipient,sender,subject,body,context,status,deleted_at,deleted_by) values
 ('30000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000001','old@example.invalid','hola@christianarleo.com','Old accepted','body','general','accepted',now()-interval '8 days','00000000-0000-4000-8000-000000000001'),
 ('30000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000001','pending@example.invalid','hola@christianarleo.com','Old pending','body','general','pending',now()-interval '8 days','00000000-0000-4000-8000-000000000001'),
 ('30000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000001','uncertain@example.invalid','hola@christianarleo.com','Old uncertain','body','general','uncertain',now()-interval '8 days','00000000-0000-4000-8000-000000000001');
insert into public.portfolio_crm_inbound_attachments values
 ('20000000-0000-4000-8000-000000000010','10000000-0000-4000-8000-000000000003');
select cga_mail_private.purge_expired_trash(100);
do $$begin
 if exists(select 1 from public.portfolio_crm_inbound where id='20000000-0000-4000-8000-000000000010') then raise exception 'expired inbound trash not purged';end if;
 if not exists(select 1 from public.portfolio_crm_inbound where id='20000000-0000-4000-8000-000000000011') then raise exception 'recent trash purged too early';end if;
 if exists(select 1 from public.portfolio_crm_mail where id='30000000-0000-4000-8000-000000000010') then raise exception 'expired accepted outbound not purged';end if;
 if not exists(select 1 from public.portfolio_crm_mail where id in ('30000000-0000-4000-8000-000000000011','30000000-0000-4000-8000-000000000012')) then raise exception 'pending or uncertain mail purged';end if;
 if not exists(select 1 from public.portfolio_crm_files where id='10000000-0000-4000-8000-000000000001') then raise exception 'purge deleted file metadata';end if;
 if (select count(*) from public.portfolio_crm_mail_purge_audit where message_id in ('20000000-0000-4000-8000-000000000010','30000000-0000-4000-8000-000000000010'))<>2 then raise exception 'purge audit missing';end if;
 if exists(select 1 from information_schema.columns where table_schema='public' and table_name='portfolio_crm_mail_purge_audit' and column_name in ('body','recipient','sender')) then raise exception 'purge audit contains message content or address';end if;
end$$;
select 'I00 SQL contract passed' as result;
