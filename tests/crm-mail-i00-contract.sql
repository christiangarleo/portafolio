\set ON_ERROR_STOP on
do $$begin
 if to_regclass('public.portfolio_crm_mail_categories') is null then raise exception 'missing private mail category catalog';end if;
 if to_regclass('public.portfolio_crm_inbound_category_links') is null or to_regclass('public.portfolio_crm_outbound_category_links') is null then raise exception 'missing many-to-many message categories';end if;
 if to_regclass('public.portfolio_crm_file_preferences') is null then raise exception 'missing private file preferences';end if;
 if to_regprocedure('public.reserve_portfolio_crm_general_mail(uuid,uuid,text,text,text,uuid,text,text[])') is null or to_regprocedure('public.reserve_portfolio_crm_mail(uuid,uuid,uuid,text,text,text,text,uuid,text[])') is null then raise exception 'category-aware reservation overloads missing';end if;
 if to_regclass('public.portfolio_crm_mail_purge_audit') is null then raise exception 'missing minimal purge audit';end if;
 if to_regclass('public.portfolio_crm_inbound_state') is null or to_regclass('public.portfolio_crm_outbound_state') is null then raise exception 'dedicated message state tables missing';end if;
end$$;
insert into public.portfolio_cv_admins values
 ('00000000-0000-4000-8000-000000000001','admin1@example.invalid'),
 ('00000000-0000-4000-8000-000000000002','admin2@example.invalid');
insert into public.portfolio_crm_files(id,user_id,name,mime,size,sha,scan_status,scan_sha) values
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','attachment.pdf','application/pdf',100,'sha-1','clean','sha-1'),
 ('10000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000002','other.pdf','application/pdf',100,'sha-2','clean','sha-2'),
 ('10000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001','old-attachment.pdf','application/pdf',100,'sha-3','clean','sha-3');
insert into public.portfolio_crm_inbound(id,provider_email_id,sender,recipients,subject,body) values
 ('20000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000001','sender@example.invalid',array['hola@christianarleo.com'],'Inbound','Original body');
insert into public.portfolio_crm_mail(id,actor_id,recipient,sender,subject,body,context,status) values
 ('30000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','recipient@example.invalid','hola@christianarleo.com','Outbound','Original body','general','accepted');
insert into public.portfolio_crm_inbound_attachments values
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"email":"admin1@example.invalid"}',false);
set role authenticated;
do $$begin
 if (select count(*) from public.portfolio_crm_mail_categories)<>11 then raise exception 'expected 11 approved categories';end if;
 if has_table_privilege('authenticated','public.portfolio_crm_mail','UPDATE') then raise exception 'authenticated can mutate outbound content table';end if;
 if has_table_privilege('authenticated','public.portfolio_crm_outbound_state','UPDATE') then raise exception 'authenticated bypasses mailbox RPC';end if;
 if has_table_privilege('authenticated','public.portfolio_crm_inbound_category_links','INSERT') or has_table_privilege('authenticated','public.portfolio_crm_outbound_category_links','DELETE') then raise exception 'authenticated bypasses category RPC';end if;
 if has_table_privilege('authenticated','public.portfolio_crm_mail','DELETE') then raise exception 'authenticated can hard delete outbound mail';end if;
end$$;
select public.cga_mailbox_set_categories(array['20000000-0000-4000-8000-000000000001']::uuid[],'{}'::uuid[],array['general']);
select public.cga_mailbox_set_categories('{}'::uuid[],array['30000000-0000-4000-8000-000000000001']::uuid[],array['clientes']);
insert into public.portfolio_crm_file_preferences(user_id,file_id,favorite,tags,last_used_at) values
 ('00000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',true,array['marketing','propuestas'],now());
update public.portfolio_crm_inbound set read_at=now() where id='20000000-0000-4000-8000-000000000001';
select public.cga_mailbox_update_states('archive',array['20000000-0000-4000-8000-000000000001']::uuid[],array['30000000-0000-4000-8000-000000000001']::uuid[]);
select public.cga_mailbox_update_states('star',array['20000000-0000-4000-8000-000000000001']::uuid[],'{}'::uuid[]);
select public.cga_mailbox_update_states('trash','{}'::uuid[],array['30000000-0000-4000-8000-000000000001']::uuid[]);
do $$begin
 begin
  insert into public.portfolio_crm_file_preferences(user_id,file_id,tags) values(auth.uid(),'10000000-0000-4000-8000-000000000003',array['one,two']);
  raise exception 'invalid file tag accepted';
 exception when check_violation then null;end;
 begin
  insert into public.portfolio_crm_inbound_category_links(inbound_id,category_id) values('20000000-0000-4000-8000-000000000001','not-approved');
  raise exception 'invalid category accepted';
 exception when insufficient_privilege then null;end;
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
 if (select count(*) from public.portfolio_crm_outbound_state)<>0 then raise exception 'outbound state visible to non-admin';end if;
end$$;
reset role;
do $$begin
 if has_table_privilege('anon','public.portfolio_crm_file_preferences','SELECT') then raise exception 'anon can read file preferences';end if;
 if has_function_privilege('authenticated','cga_mail_private.purge_expired_trash(integer)','EXECUTE') then raise exception 'authenticated can purge';end if;
 if exists(select 1 from cron.job where jobname='cga-crm-mail-trash-purge') then raise exception 'purge activated without independent release gate';end if;
end$$;
-- Seed retention cases. Only 8-day trashed, final outbound and inbound messages may purge.
insert into public.portfolio_crm_inbound(id,provider_email_id,sender,recipients,subject,body) values
 ('20000000-0000-4000-8000-000000000010','a0000000-0000-4000-8000-000000000010','old@example.invalid','{}','Old trash','body'),
 ('20000000-0000-4000-8000-000000000011','a0000000-0000-4000-8000-000000000011','recent@example.invalid','{}','Recent trash','body');
do $$begin if (select count(*) from public.portfolio_crm_inbound_state where message_id in ('20000000-0000-4000-8000-000000000010','20000000-0000-4000-8000-000000000011'))<>2 then raise exception 'inbound state trigger missing';end if;end$$;
update public.portfolio_crm_inbound_state set deleted_at=case when message_id='20000000-0000-4000-8000-000000000010' then now()-interval '8 days' else now()-interval '6 days' end,deleted_by='00000000-0000-4000-8000-000000000001' where message_id in ('20000000-0000-4000-8000-000000000010','20000000-0000-4000-8000-000000000011');
insert into public.portfolio_crm_mail(id,actor_id,recipient,sender,subject,body,context,status) values
 ('30000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000001','old@example.invalid','hola@christianarleo.com','Old accepted','body','general','accepted'),
 ('30000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000001','pending@example.invalid','hola@christianarleo.com','Old pending','body','general','pending'),
 ('30000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000001','uncertain@example.invalid','hola@christianarleo.com','Old uncertain','body','general','uncertain');
do $$begin if (select count(*) from public.portfolio_crm_outbound_state where message_id in ('30000000-0000-4000-8000-000000000010','30000000-0000-4000-8000-000000000011','30000000-0000-4000-8000-000000000012'))<>3 then raise exception 'outbound state trigger missing';end if;end$$;
update public.portfolio_crm_outbound_state set deleted_at=now()-interval '8 days',deleted_by='00000000-0000-4000-8000-000000000001' where message_id in ('30000000-0000-4000-8000-000000000010','30000000-0000-4000-8000-000000000011','30000000-0000-4000-8000-000000000012');
insert into public.portfolio_crm_inbound_attachments values
 ('20000000-0000-4000-8000-000000000011','10000000-0000-4000-8000-000000000003');
update public.portfolio_crm_inbound set received_at=now()-interval '9 days' where id='20000000-0000-4000-8000-000000000010';
update public.portfolio_crm_mail set created_at=now()-interval '9 days' where id='30000000-0000-4000-8000-000000000010';
-- Protected examples: lead history, reply routing, linked attachments and an outbound reply.
insert into public.portfolio_crm_mail(id,actor_id,recipient,sender,subject,body,context,status,created_at,lead_id,reply_address,in_reply_to) values
 ('30000000-0000-4000-8000-000000000020','00000000-0000-4000-8000-000000000001','protected@example.invalid','hola@christianarleo.com','Protected lead','body','general','accepted',now()-interval '9 days','40000000-0000-4000-8000-000000000020',null,null),
 ('30000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000001','route@example.invalid','hola@christianarleo.com','Protected route','body','general','accepted',now()-interval '9 days',null,'fixture-route',null),
 ('30000000-0000-4000-8000-000000000022','00000000-0000-4000-8000-000000000001','reply@example.invalid','hola@christianarleo.com','Protected reply','body','general','accepted',now()-interval '9 days',null,null,'20000000-0000-4000-8000-000000000011');
update public.portfolio_crm_outbound_state set deleted_at=now()-interval '8 days',deleted_by='00000000-0000-4000-8000-000000000001' where message_id in ('30000000-0000-4000-8000-000000000020','30000000-0000-4000-8000-000000000021','30000000-0000-4000-8000-000000000022');
insert into public.portfolio_crm_inbound(id,provider_email_id,sender,subject,body,received_at,lead_id,outbound_id,attachment_count) values
 ('20000000-0000-4000-8000-000000000020','a0000000-0000-4000-8000-000000000020','protected@example.invalid','Protected lead','body',now()-interval '9 days','40000000-0000-4000-8000-000000000020',null,0),
 ('20000000-0000-4000-8000-000000000021','a0000000-0000-4000-8000-000000000021','protected@example.invalid','Protected association','body',now()-interval '9 days',null,'30000000-0000-4000-8000-000000000021',0),
 ('20000000-0000-4000-8000-000000000022','a0000000-0000-4000-8000-000000000022','protected@example.invalid','Protected attachment','body',now()-interval '9 days',null,null,1);
update public.portfolio_crm_inbound_state set deleted_at=now()-interval '8 days',deleted_by='00000000-0000-4000-8000-000000000001' where message_id in ('20000000-0000-4000-8000-000000000020','20000000-0000-4000-8000-000000000021','20000000-0000-4000-8000-000000000022');
insert into public.portfolio_crm_inbound_personal_tags(user_id,message_id,tags) values('00000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000010',array['Retirar']),('00000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000011',array['Conservar']);
insert into public.portfolio_crm_outbound_personal_tags(user_id,message_id,tags) values('00000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000010',array['Retirar']);
select cga_mail_private.purge_expired_trash(100);
do $cga_purge_tags$
begin
 if exists(select 1 from public.portfolio_crm_inbound_personal_tags where message_id='20000000-0000-4000-8000-000000000010') or exists(select 1 from public.portfolio_crm_outbound_personal_tags where message_id='30000000-0000-4000-8000-000000000010') then raise exception 'purged mail retained private tags';end if;
 if not exists(select 1 from public.portfolio_crm_inbound_personal_tags where message_id='20000000-0000-4000-8000-000000000011') then raise exception 'recent trash tags removed early';end if;
end$cga_purge_tags$;
do $$begin
 if (select count(*) from public.portfolio_crm_mail where id in ('30000000-0000-4000-8000-000000000020','30000000-0000-4000-8000-000000000021','30000000-0000-4000-8000-000000000022') and body='body')<>3 then raise exception 'protected outbound changed';end if;
 if (select count(*) from public.portfolio_crm_inbound where id in ('20000000-0000-4000-8000-000000000020','20000000-0000-4000-8000-000000000021','20000000-0000-4000-8000-000000000022') and body='body')<>3 then raise exception 'protected inbound changed';end if;
 if public.cga_is_retired_inbound('a0000000-0000-4000-8000-000000000010') then raise exception 'postgres should not call service RPC';end if;
exception when raise_exception then if sqlerrm<>'forbidden' then raise;end if;
end$$;
do $$begin
 if exists(select 1 from public.portfolio_crm_inbound where id='20000000-0000-4000-8000-000000000010') then raise exception 'expired inbound trash not purged';end if;
 if not exists(select 1 from public.portfolio_crm_inbound where id='20000000-0000-4000-8000-000000000011') then raise exception 'recent trash purged too early';end if;
 if not exists(select 1 from public.portfolio_crm_mail where id='30000000-0000-4000-8000-000000000010' and status='accepted' and subject='[Mensaje eliminado]' and body='[Contenido eliminado]') then raise exception 'canonical reservation not preserved/redacted';end if;
 if not exists(select 1 from public.portfolio_crm_mail where id in ('30000000-0000-4000-8000-000000000011','30000000-0000-4000-8000-000000000012')) then raise exception 'pending or uncertain mail purged';end if;
 if exists(select 1 from public.portfolio_crm_inbound_state where message_id='20000000-0000-4000-8000-000000000010') or not exists(select 1 from public.portfolio_crm_outbound_state where message_id='30000000-0000-4000-8000-000000000010' and purged_at is not null) then raise exception 'purge state inconsistent';end if;
 if not exists(select 1 from public.portfolio_crm_files where id='10000000-0000-4000-8000-000000000001') then raise exception 'purge deleted file metadata';end if;
 if (select count(*) from public.portfolio_crm_mail_purge_audit where message_id in ('20000000-0000-4000-8000-000000000010','30000000-0000-4000-8000-000000000010'))<>2 then raise exception 'purge audit missing';end if;
 if exists(select 1 from information_schema.columns where table_schema='public' and table_name='portfolio_crm_mail_purge_audit' and column_name in ('body','recipient','sender')) then raise exception 'purge audit contains message content or address';end if;
end$$;

-- Old and current callers never reserve a retired ID; webhook lookup is terminal.
set role service_role;
do $$declare r jsonb;begin
 if not public.cga_is_retired_inbound('a0000000-0000-4000-8000-000000000010') or public.cga_is_retired_inbound('a0000000-0000-4000-8000-000000000011') then raise exception 'retired lookup mismatch';end if;
 if not public.cga_is_retired_inbound('A0000000-0000-4000-8000-000000000010') then raise exception 'uppercase UUID replay bypass';end if;
 begin perform public.cga_is_retired_inbound('invalid');raise exception 'invalid UUID accepted';exception when raise_exception then if sqlerrm<>'invalid_provider_id' then raise;end if;end;
 r:=public.reserve_portfolio_crm_general_mail('30000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000001','old@example.invalid','Old accepted','body',null,'hola@christianarleo.com');
 if r->>'status'<>'conflict' then raise exception 'legacy replay not blocked: %',r;end if;
 r:=public.reserve_portfolio_crm_general_mail('30000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000001','old@example.invalid','Old accepted','body',null,'hola@christianarleo.com',array['general']);
 if r->>'status'<>'conflict' then raise exception 'new replay not blocked: %',r;end if;
 begin
  insert into public.portfolio_crm_inbound(id,provider_email_id,sender,subject,body) values('20000000-0000-4000-8000-000000000099','a0000000-0000-4000-8000-000000000010','old@example.invalid','Replay','body');
  raise exception 'provider replay resurrected inbound message';
 exception when raise_exception then if sqlerrm<>'cga_retired_inbound_id' then raise;end if;end;
end$$;
reset role;

-- Category-aware reservations must be atomic, idempotent and server-enforced.
insert into public.portfolio_cv_leads(id,email,contact_preference,decision_status) values
 ('40000000-0000-4000-8000-000000000001','prospect@example.invalid','contactar','avanzar');
set role service_role;
do $$declare r jsonb;begin
 r:=public.reserve_portfolio_crm_general_mail('50000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','general@example.invalid','General test','Body',null,'hola@christianarleo.com',array['prospectos','general']);
 if r->>'status'<>'reserved' then raise exception 'general category reservation failed: %',r;end if;
 if (select count(*) from public.portfolio_crm_outbound_category_links where outbound_id='50000000-0000-4000-8000-000000000001')<>2 then raise exception 'general categories not persisted atomically';end if;
 r:=public.reserve_portfolio_crm_general_mail('50000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','general@example.invalid','General test','Body',null,'hola@christianarleo.com',array['general','prospectos']);
 if r->>'status'<>'pending' then raise exception 'same category retry not idempotent: %',r;end if;
 r:=public.reserve_portfolio_crm_general_mail('50000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','general@example.invalid','General test','Body',null,'hola@christianarleo.com',array['clientes']);
 if r->>'status'<>'conflict' then raise exception 'category mismatch did not conflict: %',r;end if;
 r:=public.reserve_portfolio_crm_general_mail('50000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000001','bad@example.invalid','Too many','Body',null,'hola@christianarleo.com',array['clientes','prospectos','general','alertas']);
 if r->>'status'<>'invalid_category' then raise exception 'more than three categories accepted: %',r;end if;
 if exists(select 1 from public.portfolio_crm_mail where id='50000000-0000-4000-8000-000000000004') then raise exception 'invalid category count reserved message';end if;
 r:=public.reserve_portfolio_crm_general_mail('50000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','bad@example.invalid','Invalid','Body',null,'hola@christianarleo.com',array['unknown']);
 if r->>'status'<>'invalid_category' then raise exception 'invalid category accepted: %',r;end if;
 if exists(select 1 from public.portfolio_crm_mail where id='50000000-0000-4000-8000-000000000002') then raise exception 'invalid category reserved message';end if;
 r:=public.reserve_portfolio_crm_mail('50000000-0000-4000-8000-000000000003','40000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','Followup','Body','followup','hola@christianarleo.com',null,array['prospectos']);
 if r->>'status'<>'reserved' then raise exception 'lead category reservation failed: %',r;end if;
 if (select count(*) from public.portfolio_crm_outbound_category_links where outbound_id='50000000-0000-4000-8000-000000000003' and category_id='prospectos')<>1 then raise exception 'lead category not persisted';end if;
end$$;
reset role;
do $$begin
 if has_function_privilege('authenticated','public.reserve_portfolio_crm_general_mail(uuid,uuid,text,text,text,uuid,text,text[])','EXECUTE') then raise exception 'authenticated can reserve server mail directly';end if;
 if has_function_privilege('anon','public.reserve_portfolio_crm_mail(uuid,uuid,uuid,text,text,text,text,uuid,text[])','EXECUTE') then raise exception 'anon can reserve lead mail';end if;
end$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"email":"admin1@example.invalid"}',false);
set role authenticated;
do $$declare r jsonb;begin
 r:=public.cga_mailbox_list('archived',null,null,false,'Inbound',30,0);
 if (r->>'total')::integer<>1 or r->'items'->0->>'direction'<>'inbound' then raise exception 'archived mailbox query failed: %',r;end if;
 r:=public.cga_mailbox_list('trash',null,null,false,'Outbound',30,0);
 if (r->>'total')::integer<>1 or r->'items'->0->>'direction'<>'outbound' then raise exception 'trash mailbox query failed: %',r;end if;
 r:=public.cga_mailbox_update_states('restore','{}'::uuid[],array['30000000-0000-4000-8000-000000000001']::uuid[]);
 if r->>'updated'<>'1' then raise exception 'restore failed: %',r;end if;
 r:=public.cga_mailbox_list('archived',null,null,false,'Outbound',30,0);
 if (r->>'total')::integer<>1 then raise exception 'restore did not preserve previous archive state: %',r;end if;
 r:=public.cga_mailbox_update_states('unarchive',array['20000000-0000-4000-8000-000000000001']::uuid[],array['30000000-0000-4000-8000-000000000001']::uuid[]);
 if r->>'updated'<>'2' then raise exception 'bulk unarchive failed: %',r;end if;
 r:=public.cga_mailbox_update_states('unread',array['20000000-0000-4000-8000-000000000001']::uuid[],'{}'::uuid[]);
 if r->>'updated'<>'1' then raise exception 'mark unread failed: %',r;end if;
 r:=public.cga_mailbox_list('unread',null,null,true,'Inbound',30,0);
 if (r->>'total')::integer<>1 then raise exception 'unread + unassigned + search filters failed: %',r;end if;
 r:=public.cga_mailbox_set_categories(array['20000000-0000-4000-8000-000000000001']::uuid[],array['30000000-0000-4000-8000-000000000001']::uuid[],array['prospectos','general']::text[]);
 if r->>'inbound_updated'<>'1' or r->>'outbound_updated'<>'1' then raise exception 'bulk classification failed: %',r;end if;
 r:=public.cga_mailbox_list('received',null,'prospectos',false,'Inbound',30,0);
 if (r->>'total')::integer<>1 then raise exception 'category filter failed: %',r;end if;
 r:=public.cga_mailbox_set_categories(array['20000000-0000-4000-8000-000000000001']::uuid[],'{}'::uuid[],'{}'::text[]);
 if r->>'inbound_updated'<>'1' then raise exception 'inbound unclassification failed: %',r;end if;
 r:=public.cga_mailbox_list('pending',null,null,false,'Inbound',30,0);
 if (r->>'total')::integer<>1 then raise exception 'pending unclassified view failed: %',r;end if;
 r:=public.cga_mailbox_update_states('star',array['20000000-0000-4000-8000-000000000001']::uuid[],array['30000000-0000-4000-8000-000000000001']::uuid[]);
 if r->>'updated'<>'2' then raise exception 'bulk star failed: %',r;end if;
 r:=public.cga_mailbox_list('starred',null,null,false,'Outbound',30,0);
 if (r->>'total')::integer<>1 then raise exception 'starred outbound view failed: %',r;end if;
 r:=public.cga_mailbox_update_states('trash','{}'::uuid[],array['30000000-0000-4000-8000-000000000001']::uuid[]);
 if r->>'updated'<>'1' then raise exception 'move outbound to trash failed: %',r;end if;
 r:=public.cga_mailbox_list('trash',null,null,false,'Outbound',30,0);
 if (r->>'total')::integer<>1 then raise exception 'trash search failed: %',r;end if;
 r:=public.cga_mailbox_update_states('restore','{}'::uuid[],array['30000000-0000-4000-8000-000000000001']::uuid[]);
 if r->>'updated'<>'1' then raise exception 'second restore failed: %',r;end if;
 begin
  perform public.cga_mailbox_update_states(null,array['20000000-0000-4000-8000-000000000001']::uuid[],'{}'::uuid[]);
  raise exception 'null action accepted';
 exception when raise_exception then if sqlerrm<>'invalid_action' then raise;end if;end;
 begin
  perform public.cga_mailbox_update_states('trash','{}'::uuid[],array['30000000-0000-4000-8000-000000000011']::uuid[]);
  raise exception 'pending outbound was moved to trash';
 exception when raise_exception then if sqlerrm<>'unresolved_delivery' then raise;end if;end;
 begin
  perform public.cga_mailbox_set_categories(array['20000000-0000-4000-8000-000000000001']::uuid[],'{}'::uuid[],array['clientes','prospectos','proyectos','alertas']::text[]);
  raise exception 'more than three categories accepted by mailbox classifier';
 exception when raise_exception then if sqlerrm<>'invalid_categories' then raise;end if;end;
end$$;
reset role;
do $$begin
 if not has_function_privilege('authenticated','public.cga_mailbox_list(text,text,text,boolean,text,integer,integer)','EXECUTE') then raise exception 'authenticated mailbox list not granted';end if;
 if has_function_privilege('anon','public.cga_mailbox_list(text,text,text,boolean,text,integer,integer)','EXECUTE') then raise exception 'anon can list mailbox';end if;
 if has_function_privilege('anon','public.cga_mailbox_update_states(text,uuid[],uuid[])','EXECUTE') then raise exception 'anon can update mailbox state';end if;
 if has_function_privilege('anon','public.cga_mailbox_set_categories(uuid[],uuid[],text[])','EXECUTE') then raise exception 'anon can classify messages';end if;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
select set_config('request.jwt.claims','{"email":"not-admin@example.invalid"}',false);
set role authenticated;
do $$begin
 begin
  perform public.cga_mailbox_list('received',null,null,false,null,30,0);
  raise exception 'non-admin listed mailbox';
 exception when raise_exception then if sqlerrm<>'forbidden' then raise;end if;end;
end$$;
reset role;


-- Reclassification must never change immutable send intent or restart a send.
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"email":"admin1@example.invalid"}',false);
set role authenticated;
select public.cga_mailbox_set_categories('{}'::uuid[],array['50000000-0000-4000-8000-000000000001']::uuid[],array['clientes']);
do $$begin
 if has_table_privilege('authenticated','public.portfolio_crm_mail_reservation_categories','INSERT') or has_table_privilege('authenticated','public.portfolio_crm_mail_reservation_categories','SELECT') or has_function_privilege('authenticated','public.cga_is_retired_inbound(text)','EXECUTE') then raise exception 'private reservation or retirement permissions leaked';end if;
 if (public.cga_mailbox_list('trash',null,null,false,'Mensaje eliminado',30,0)->>'total')::integer<>0 then raise exception 'purged outbound still visible';end if;
end$$;
reset role;
set role service_role;
do $$declare r jsonb;begin
 r:=public.reserve_portfolio_crm_general_mail('50000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','general@example.invalid','General test','Body',null,'hola@christianarleo.com',array['general','prospectos']);
 if r->>'status'<>'pending' then raise exception 'original retry broken after reclassification: %',r;end if;
 r:=public.reserve_portfolio_crm_general_mail('50000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','general@example.invalid','General test','Body',null,'hola@christianarleo.com',array['clientes']);
 if r->>'status'<>'conflict' then raise exception 'edited category changed send intent: %',r;end if;
 if has_table_privilege('service_role','public.portfolio_crm_mail_reservation_categories','UPDATE') or has_table_privilege('service_role','public.portfolio_crm_mail_reservation_categories','DELETE') then raise exception 'snapshot mutable by service';end if;
end$$;
reset role;


-- Explicit graph, cycle safety, same-subject isolation, trash and permissions.
begin;
insert into public.portfolio_crm_inbound(id,provider_email_id,sender,recipients,subject,body) values
 ('99000000-0000-4000-8000-000000000001','a9900000-0000-4000-8000-000000000001','thread@example.invalid',array['hola@christianarleo.com'],'Same subject','Root'),
 ('99000000-0000-4000-8000-000000000002','a9900000-0000-4000-8000-000000000002','thread@example.invalid',array['hola@christianarleo.com'],'Same subject','Linked reply'),
 ('99000000-0000-4000-8000-000000000003','a9900000-0000-4000-8000-000000000003','thread@example.invalid',array['hola@christianarleo.com'],'Same subject','Unrelated');
insert into public.portfolio_crm_mail(id,actor_id,recipient,sender,subject,body,context,status,in_reply_to) values
 ('99100000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','thread@example.invalid','hola@christianarleo.com','Same subject','Reply','general','accepted','99000000-0000-4000-8000-000000000001'),
 ('99100000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','thread@example.invalid','hola@christianarleo.com','Same subject','Next reply','general','accepted','99000000-0000-4000-8000-000000000002'),
 ('99100000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001','thread@example.invalid','hola@christianarleo.com','Same subject','Pending reply','general','pending','99000000-0000-4000-8000-000000000001');
update public.portfolio_crm_inbound set outbound_id='99100000-0000-4000-8000-000000000001' where id='99000000-0000-4000-8000-000000000002';
update public.portfolio_crm_inbound set outbound_id='99100000-0000-4000-8000-000000000002' where id='99000000-0000-4000-8000-000000000001';
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"email":"admin1@example.invalid"}',false);
set role authenticated;
do $cga_test$declare r jsonb;begin
 r:=public.cga_mailbox_thread('inbound','99000000-0000-4000-8000-000000000001',50);
 if (r->>'total')::integer<>3 or jsonb_array_length(r->'items')<>3 then raise exception 'thread graph/cycle failed: %',r;end if;
 if exists(select 1 from jsonb_array_elements(r->'items') item where item->>'message_id' in ('99000000-0000-4000-8000-000000000003','99100000-0000-4000-8000-000000000003') or item ? 'bcc' or item ? 'recipient') then raise exception 'unrelated or private metadata leaked';end if;
 r:=public.cga_mailbox_thread('outbound','99100000-0000-4000-8000-000000000002',1);
 if (r->>'total')::integer<>3 or jsonb_array_length(r->'items')<>1 then raise exception 'bounded thread failed';end if;
 if (public.cga_mailbox_thread('inbound','99000000-0000-4000-8000-000000000003',50)->>'total')::integer<>0 then raise exception 'subject-only matching';end if;
 r:=public.cga_mailbox_list_grouped('received','hola@christianarleo.com',null,false,'Same subject',1,0,true,null);
 if (r->>'total')::integer<>2 or jsonb_array_length(r->'items')<>1 then raise exception 'group before pagination failed: %',r;end if;
 r:=public.cga_mailbox_list_grouped('received','hola@christianarleo.com',null,false,'Same subject',1,1,true,null);
 if (r->>'total')::integer<>2 or jsonb_array_length(r->'items')<>1 or r->'items'->0->>'thread_key'<>'inbound:99000000-0000-4000-8000-000000000001' or (r->'items'->0->>'matching_count')::integer<>2 then raise exception 'group stable second page failed: %',r;end if;
 r:=public.cga_mailbox_list_grouped('received',null,null,false,'Same subject',1,0,true,'inbound:99000000-0000-4000-8000-000000000001');
 if (r->>'total')::integer<>2 or jsonb_array_length(r->'items')<>1 then raise exception 'group member pagination failed: %',r;end if;
 -- Noncanonical node and nonexistent key are not accepted as component identifiers.
 r:=public.cga_mailbox_list_grouped('received',null,null,false,'Same subject',30,0,true,'outbound:99100000-0000-4000-8000-000000000001');
 if (r->>'total')::integer<>0 then raise exception 'noncanonical drilldown key accepted';end if;
 r:=public.cga_mailbox_list_grouped('received',null,null,false,'Same subject',30,0,true,'inbound:99999999-0000-4000-8000-000000000001');
 if (r->>'total')::integer<>0 then raise exception 'nonexistent drilldown key accepted';end if;
 -- The canonical inbound anchor need not match a sent-view filter; only visible matching members are returned.
 r:=public.cga_mailbox_list_grouped('sent',null,null,false,'Same subject',30,0,true,'inbound:99000000-0000-4000-8000-000000000001');
 if (r->>'total')::integer<>2 or exists(select 1 from jsonb_array_elements(r->'items') v where v->>'direction'<>'outbound' or v->>'thread_key'<>'inbound:99000000-0000-4000-8000-000000000001') then raise exception 'cross-view canonical drilldown failed: %',r;end if;
 r:=public.cga_mailbox_list_grouped('received',null,null,false,'Linked reply',30,0,true,null);
 if (r->>'total')::integer<>1 or (r->'items'->0->>'matching_count')::integer<>1 then raise exception 'group combined search failed: %',r;end if;
 r:=public.cga_mailbox_list_grouped('sent',null,null,false,'Same subject',30,0,true,null);
 if (r->>'total')::integer<>2 then raise exception 'pending singleton vs accepted group failed: %',r;end if;
 r:=public.cga_mailbox_list('received',null,null,false,'Same subject',30,0);
 if (r->>'total')::integer<>3 or r->'items'->0 ? 'thread_key' then raise exception 'legacy response shape changed: %',r;end if;
 begin
  perform public.cga_mailbox_list_grouped('trash',null,null,false,null,30,0,true,null);
  raise exception 'grouped trash allowed';
 exception when raise_exception then if sqlerrm<>'invalid_grouping' then raise;end if;end;
 perform public.cga_mailbox_update_states('trash',array['99000000-0000-4000-8000-000000000002']::uuid[],'{}'::uuid[]);
 r:=public.cga_mailbox_thread('inbound','99000000-0000-4000-8000-000000000001',50);
 if (r->>'total')::integer<>2 or exists(select 1 from jsonb_array_elements(r->'items') item where item->>'message_id'='99000000-0000-4000-8000-000000000002') then raise exception 'trash leaked to thread';end if;
 begin
  perform public.cga_mailbox_thread('inbound','99000000-0000-4000-8000-000000000002',50);
  raise exception 'trash anchor accepted';
 exception when raise_exception then if sqlerrm<>'thread_not_found' then raise;end if;end;
 begin
  perform public.cga_mailbox_thread('inbound','99000000-0000-4000-8000-000000000001',101);
  raise exception 'invalid thread limit accepted';
 exception when raise_exception then if sqlerrm<>'invalid_thread' then raise;end if;end;
end$cga_test$;
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
select set_config('request.jwt.claims','{"email":"not-admin@example.invalid"}',false);
set role authenticated;
do $cga_test$begin
 begin
  perform public.cga_mailbox_thread('inbound','99000000-0000-4000-8000-000000000001',50);
  raise exception 'unauthorized thread query';
 exception when raise_exception then if sqlerrm<>'forbidden' then raise;end if;end;
 begin
  perform public.cga_mailbox_list_grouped('received',null,null,false,null,30,0,true,null);
  raise exception 'unauthorized grouped query';
 exception when raise_exception then if sqlerrm<>'forbidden' then raise;end if;end;
 if exists(select 1 from cga_mail_private.mail_thread_edges()) then raise exception 'non-admin graph leak';end if;
end$cga_test$;
reset role;
do $cga_test$begin
 if has_function_privilege('anon','public.cga_mailbox_thread(text,uuid,integer)','EXECUTE') or has_function_privilege('service_role','public.cga_mailbox_thread(text,uuid,integer)','EXECUTE') then raise exception 'excess thread RPC permissions';end if;
 if has_function_privilege('anon','public.cga_mailbox_list_grouped(text,text,text,boolean,text,integer,integer,boolean,text)','EXECUTE') or has_function_privilege('service_role','public.cga_mailbox_list_grouped(text,text,text,boolean,text,integer,integer,boolean,text)','EXECUTE') or has_function_privilege('anon','cga_mail_private.mail_thread_edges()','EXECUTE') then raise exception 'excess grouped RPC permissions';end if;
end$cga_test$;
-- Private labels: two approved actors, one unauthorized actor, same message.
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"email":"admin1@example.invalid"}',false);
set role authenticated;
select public.cga_mailbox_set_personal_tags('inbound','99000000-0000-4000-8000-000000000001',array['Seguimiento','Prioridad']);
select public.cga_mailbox_set_personal_tags('outbound','99100000-0000-4000-8000-000000000001',array['Seguimiento']);
do $cga_personal_test$
declare r jsonb;
begin
 if not (public.cga_mailbox_personal_tag_catalog() @> '["Prioridad","Seguimiento"]'::jsonb) then raise exception 'personal catalog mismatch';end if;
 r:=public.cga_mailbox_list_personal('received','hola@christianarleo.com',null,false,'Same subject',1,0,true,null,'seguimiento',true);
 if (r->>'total')::integer<>1 or r->'items'->0->'personal_tags'<> '["Seguimiento","Prioridad"]'::jsonb then raise exception 'personal filter/group mismatch: %',r;end if;
 r:=public.cga_mailbox_list_grouped('received',null,null,false,'Same subject',30,0,true,null);
 if r->'items'->0 ? 'personal_tags' then raise exception 'legacy shape changed';end if;
 if has_table_privilege('authenticated','public.portfolio_crm_inbound_personal_tags','INSERT') or has_table_privilege('authenticated','public.portfolio_crm_outbound_personal_tags','UPDATE') then raise exception 'direct personal tag write allowed';end if;
 begin
  perform public.cga_mailbox_set_personal_tags('inbound','99000000-0000-4000-8000-000000000001',array['A','a']);
  raise exception 'duplicate tag allowed';
 exception when raise_exception then if sqlerrm<>'invalid_personal_tags' then raise;end if;end;
 begin
  perform public.cga_mailbox_set_personal_tags('inbound','99000000-0000-4000-8000-000000000002',array['Hidden']);
  raise exception 'trash tag mutation allowed';
 exception when raise_exception then if sqlerrm<>'message_not_available' then raise;end if;end;
end$cga_personal_test$;
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
select set_config('request.jwt.claims','{"email":"admin2@example.invalid"}',false);
set role authenticated;
do $cga_personal_test$
begin
 if public.cga_mailbox_personal_tag_catalog()<>'[]'::jsonb or exists(select 1 from public.portfolio_crm_inbound_personal_tags) or exists(select 1 from public.portfolio_crm_outbound_personal_tags) then raise exception 'cross-owner tag leak';end if;
 if (public.cga_mailbox_list_personal('received',null,null,false,'Same subject',30,0,false,null,'Seguimiento',true)->>'total')::integer<>0 then raise exception 'cross-owner filter leak';end if;
end$cga_personal_test$;
select public.cga_mailbox_set_personal_tags('inbound','99000000-0000-4000-8000-000000000001',array['Otro']);
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"email":"admin1@example.invalid"}',false);
set role authenticated;
do $cga_personal_test$
begin
 if (select tags from public.portfolio_crm_inbound_personal_tags where message_id='99000000-0000-4000-8000-000000000001')<>array['Seguimiento','Prioridad'] then raise exception 'owner tags overwritten';end if;
 perform public.cga_mailbox_update_states('trash',array['99000000-0000-4000-8000-000000000001']::uuid[],'{}'::uuid[]);
 perform public.cga_mailbox_update_states('restore',array['99000000-0000-4000-8000-000000000001']::uuid[],'{}'::uuid[]);
 if (select tags from public.portfolio_crm_inbound_personal_tags where message_id='99000000-0000-4000-8000-000000000001')<>array['Seguimiento','Prioridad'] then raise exception 'restore lost tags';end if;
 perform public.cga_mailbox_set_personal_tags('inbound','99000000-0000-4000-8000-000000000001','{}');
 if exists(select 1 from public.portfolio_crm_inbound_personal_tags where message_id='99000000-0000-4000-8000-000000000001') then raise exception 'empty tags not removed';end if;
end$cga_personal_test$;
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
select set_config('request.jwt.claims','{"email":"not-admin@example.invalid"}',false);
set role authenticated;
do $cga_personal_test$
begin
 if exists(select 1 from public.portfolio_crm_inbound_personal_tags) then raise exception 'unauthorized tag leak';end if;
 begin
  perform public.cga_mailbox_set_personal_tags('inbound','99000000-0000-4000-8000-000000000001',array['No']);
  raise exception 'unauthorized tag mutation';
 exception when raise_exception then if sqlerrm<>'forbidden' then raise;end if;end;
end$cga_personal_test$;
reset role;
do $cga_personal_test$
begin
 if has_function_privilege('anon','public.cga_mailbox_set_personal_tags(text,uuid,text[])','EXECUTE') or has_function_privilege('service_role','public.cga_mailbox_set_personal_tags(text,uuid,text[])','EXECUTE') or has_table_privilege('anon','public.portfolio_crm_inbound_personal_tags','SELECT') then raise exception 'excess personal tag permissions';end if;
end$cga_personal_test$;
select 'I00 personal tag contract passed';

-- UI preferences: defaults, owner isolation, validation and explicit ACLs.
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"email":"admin1@example.invalid"}',false);
set role authenticated;
do $cga_prefs_test$
begin
 if public.cga_mailbox_get_preferences()<>'{"page_size":30,"grouped":false,"shortcuts_enabled":false}'::jsonb then raise exception 'wrong preference defaults';end if;
 if public.cga_mailbox_save_preferences(50,true,true)<>'{"page_size":50,"grouped":true,"shortcuts_enabled":true}'::jsonb then raise exception 'preference save mismatch';end if;
 if public.cga_mailbox_get_preferences()<>'{"page_size":50,"grouped":true,"shortcuts_enabled":true}'::jsonb then raise exception 'preference persistence failed';end if;
 begin
  perform public.cga_mailbox_save_preferences(99,true,true);
  raise exception 'invalid page size accepted';
 exception when raise_exception then if sqlerrm<>'invalid_preferences' then raise;end if;end;
 begin
  perform public.cga_mailbox_save_preferences(30,null,false);
  raise exception 'null preference accepted';
 exception when raise_exception then if sqlerrm<>'invalid_preferences' then raise;end if;end;
end$cga_prefs_test$;
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
select set_config('request.jwt.claims','{"email":"admin2@example.invalid"}',false);
set role authenticated;
do $cga_prefs_test$
begin
 if exists(select 1 from public.portfolio_crm_mailbox_preferences) or public.cga_mailbox_get_preferences()<>'{"page_size":30,"grouped":false,"shortcuts_enabled":false}'::jsonb then raise exception 'cross-owner preferences leak';end if;
 if public.cga_mailbox_save_preferences(20,false,false)<>'{"page_size":20,"grouped":false,"shortcuts_enabled":false}'::jsonb then raise exception 'second owner save failed';end if;
 if (select count(*) from public.portfolio_crm_mailbox_preferences)<>1 then raise exception 'cross-owner preference visibility';end if;
end$cga_prefs_test$;
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"email":"admin1@example.invalid"}',false);
set role authenticated;
do $cga_prefs_test$
begin
 if public.cga_mailbox_get_preferences()<>'{"page_size":50,"grouped":true,"shortcuts_enabled":true}'::jsonb then raise exception 'second owner overwrote first';end if;
 perform public.cga_mailbox_save_preferences(30,false,false);
 if public.cga_mailbox_get_preferences()<>'{"page_size":30,"grouped":false,"shortcuts_enabled":false}'::jsonb then raise exception 'preference reset failed';end if;
end$cga_prefs_test$;
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
select set_config('request.jwt.claims','{"email":"not-admin@example.invalid"}',false);
set role authenticated;
do $cga_prefs_test$
begin
 if exists(select 1 from public.portfolio_crm_mailbox_preferences) then raise exception 'non-admin preference leak';end if;
 begin
  perform public.cga_mailbox_get_preferences();
  raise exception 'unauthorized preference read';
 exception when raise_exception then if sqlerrm<>'forbidden' then raise;end if;end;
 begin
  perform public.cga_mailbox_save_preferences(20,true,true);
  raise exception 'unauthorized preference mutation';
 exception when raise_exception then if sqlerrm<>'forbidden' then raise;end if;end;
end$cga_prefs_test$;
reset role;
do $cga_prefs_test$
begin
 if has_table_privilege('anon','public.portfolio_crm_mailbox_preferences','SELECT') or has_table_privilege('authenticated','public.portfolio_crm_mailbox_preferences','DELETE') or has_function_privilege('anon','public.cga_mailbox_get_preferences()','EXECUTE') or has_function_privilege('service_role','public.cga_mailbox_save_preferences(integer,boolean,boolean)','EXECUTE') then raise exception 'excess preference permissions';end if;
end$cga_prefs_test$;
select 'I00 mailbox preference contract passed';

rollback;
select 'I00 explicit thread contract passed';

select 'I00 SQL contract passed' as result;
