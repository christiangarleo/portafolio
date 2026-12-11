\set ON_ERROR_STOP on
begin;
-- Run after the existing R01-R05 suite; rollback every synthetic change.
do $$begin
 if has_table_privilege('authenticated','public.portfolio_crm_mail_reservation_recipients','SELECT') or has_table_privilege('anon','public.portfolio_crm_mail_reservation_recipients','SELECT') then raise exception 'CCO exposed';end if;
 if has_table_privilege('service_role','public.portfolio_crm_mail_reservation_recipients','UPDATE') or has_table_privilege('service_role','public.portfolio_crm_mail_reservation_recipients','DELETE') then raise exception 'mutable snapshot';end if;
 if has_function_privilege('authenticated','public.cga_reserve_mail_recipients(uuid,uuid,text,uuid,text,text,text,uuid,text,text[],text[],text[],text[])','EXECUTE') then raise exception 'browser can reserve directly';end if;
end$$;
set role service_role;
do $$
declare a uuid:='00000000-0000-4000-8000-000000000001'; m uuid:='80000000-0000-4000-8000-000000000001'; r jsonb; before_units bigint;
begin
 before_units:=public.cga_mail_recipient_units_24h();
 r:=public.cga_reserve_mail_recipients(m,a,'cgm20-main@example.invalid',null,'CGM20','Body','general',null,'hola@christianarleo.com',array['general'],array['cgm20-to@example.invalid'],array['cgm20-copy@example.invalid'],array['cgm20-hidden@example.invalid']);
 if r->>'status'<>'reserved' or public.cga_mail_recipient_units_24h()<>before_units+4 then raise exception 'reservation/quota failed: %',r->>'status';end if;
 r:=public.cga_reserve_mail_recipients(m,a,'cgm20-main@example.invalid',null,'CGM20','Body','general',null,'hola@christianarleo.com',array['general'],array['cgm20-to@example.invalid'],array['cgm20-copy@example.invalid'],array['cgm20-hidden@example.invalid']);
 if r->>'status'<>'pending' or public.cga_mail_recipient_units_24h()<>before_units+4 then raise exception 'retry charged again';end if;
 r:=public.cga_reserve_mail_recipients(m,a,'cgm20-main@example.invalid',null,'CGM20','Body','general',null,'hola@christianarleo.com',array['general'],array['cgm20-to@example.invalid'],array['cgm20-copy@example.invalid'],array['changed@example.invalid']);
 if r->>'status'<>'conflict' then raise exception 'changed intent accepted';end if;
 r:=public.cga_reserve_mail_recipients(m,a,'cgm20-main@example.invalid',null,'CGM20','Body','general',null,'hola@christianarleo.com',array['general'],'{}','{}','{}');
 if r->>'status'<>'conflict' then raise exception 'legacy replay changed intent';end if;
 r:=public.cga_reserve_mail_recipients('80000000-0000-4000-8000-000000000002',a,'cgm20-main2@example.invalid',null,'Other','Body','general',null,'hola@christianarleo.com',array['general'],'{}','{}',array['cgm20-hidden@example.invalid']);
 if r->>'status'<>'uncertain_previous' then raise exception 'hidden recipient replay not blocked';end if;
 r:=public.cga_reserve_mail_recipients('80000000-0000-4000-8000-000000000003',a,'cgm20-main2@example.invalid',null,'Other','Body','general',null,'hola@christianarleo.com',array['general'],array['cgm20-main2@example.invalid'],'{}','{}');
 if r->>'status'<>'invalid_recipients' then raise exception 'primary duplicate accepted';end if;
 begin
  perform public.reserve_portfolio_crm_general_mail('80000000-0000-4000-8000-000000000004',a,'cgm20-hidden@example.invalid','Legacy','Body',null,'hola@christianarleo.com',array['general']);
  raise exception 'legacy bypass';
 exception when raise_exception then if sqlerrm<>'cga_recipient_uncertain' then raise;end if;end;
end$$;
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"email":"admin1@example.invalid"}',true);
set role authenticated;
do $$begin
 if public.cga_outbound_recipients('80000000-0000-4000-8000-000000000001')->'bcc' is distinct from '["cgm20-hidden@example.invalid"]'::jsonb then raise exception 'owner cannot read BCC';end if;
end$$;
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"email":"admin2@example.invalid"}',true);
set role authenticated;
do $$begin
 if public.cga_outbound_recipients('80000000-0000-4000-8000-000000000001') is not null then raise exception 'BCC disclosed to another admin';end if;
end$$;
reset role;
insert into public.portfolio_cv_leads(id,email,contact_preference,decision_status) values('80000000-0000-4000-8000-000000000020','cgm20-blocked@example.invalid','empresa_contacta','avanzar');
insert into public.portfolio_cv_leads(id,email,contact_preference,decision_status) values('80000000-0000-4000-8000-000000000025','cgm20-lead@example.invalid','contactar','avanzar');
insert into public.portfolio_cv_leads(id,email,contact_preference,decision_status) values('80000000-0000-4000-8000-000000000028','cgm20-pending@example.invalid','contactar','pendiente');
set role service_role;
do $$
declare a uuid:='00000000-0000-4000-8000-000000000001'; r jsonb;
begin
 r:=public.cga_reserve_mail_recipients('80000000-0000-4000-8000-000000000026',a,'old@example.invalid','80000000-0000-4000-8000-000000000025','Lead','Body','followup',null,'hola@christianarleo.com',array['general'],'{}',array['copy-lead@example.invalid'],'{}');
 if r->>'status'<>'recipient_changed' then raise exception 'changed lead address accepted';end if;
 r:=public.cga_reserve_mail_recipients('80000000-0000-4000-8000-000000000027',a,'cgm20-lead@example.invalid','80000000-0000-4000-8000-000000000025','Lead','Body','followup',null,'hola@christianarleo.com',array['general'],'{}',array['copy-lead@example.invalid'],'{}');
 if r->>'status'<>'reserved' or r->>'recipient'<>'cgm20-lead@example.invalid' then raise exception 'confirmed lead reservation failed';end if;
 -- Explicit request contexts keep their labor consent/decision gates for every extra.
 r:=public.cga_reserve_mail_recipients('80000000-0000-4000-8000-000000000021',a,'cgm20-lead@example.invalid','80000000-0000-4000-8000-000000000025','Blocked explicit','Body','followup',null,'hola@christianarleo.com',array['general'],'{}','{}',array['cgm20-blocked@example.invalid']);
 if r->>'status'<>'contact_blocked' then raise exception 'explicit blocked copied recipient allowed';end if;
 r:=public.cga_reserve_mail_recipients('80000000-0000-4000-8000-000000000029',a,'cgm20-lead@example.invalid','80000000-0000-4000-8000-000000000025','Pending explicit','Body','followup',null,'hola@christianarleo.com',array['general'],'{}',array['cgm20-pending@example.invalid'],'{}');
 if r->>'status'<>'decision_changed' then raise exception 'explicit undecided copied recipient allowed';end if;
 -- Independent general correspondence must not inherit labor states merely because of a matching email.
 r:=public.cga_reserve_mail_recipients('80000000-0000-4000-8000-000000000030',a,'cgm20-new@example.invalid',null,'Independent general','Body','general',null,'hola@christianarleo.com',array['general'],'{}',array['cgm20-pending@example.invalid'],array['cgm20-blocked@example.invalid']);
 if r->>'status'<>'reserved' then raise exception 'general copied recipients incorrectly inherit labor decisions: %',r->>'status';end if;
 if not exists(select 1 from public.portfolio_crm_mail_reservation_recipients where message_id='80000000-0000-4000-8000-000000000030' and cc=array['cgm20-pending@example.invalid'] and bcc=array['cgm20-blocked@example.invalid']) then raise exception 'independent general snapshot missing';end if;
end$$;
reset role;
do $$
declare a uuid:='00000000-0000-4000-8000-000000000001'; units bigint; i integer;
begin
 units:=public.cga_mail_recipient_units_24h();
 if units>88 then raise exception 'fixture quota already exceeded';end if;
 for i in 1..(88-units)::integer loop
  insert into public.portfolio_crm_mail(id,actor_id,recipient,sender,subject,body,context,status)
  values(('81000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,a,'quota-'||i||'@example.invalid','hola@christianarleo.com','Quota','Body','general','failed');
 end loop;
end$$;
set role service_role;
do $$
declare a uuid:='00000000-0000-4000-8000-000000000001'; r jsonb;
begin
 r:=public.cga_reserve_mail_recipients('80000000-0000-4000-8000-000000000022',a,'cgm20-quota@example.invalid',null,'Quota','Body','general',null,'hola@christianarleo.com',array['general'],array['one@example.invalid'],array['two@example.invalid'],'{}');
 if r->>'status'<>'limit' or public.cga_mail_recipient_units_24h()<>88 then raise exception 'weighted quota overflow';end if;
 r:=public.cga_reserve_mail_recipients('80000000-0000-4000-8000-000000000023',a,'cgm20-quota@example.invalid',null,'Quota','Body','general',null,'hola@christianarleo.com',array['general'],'{}',array['one@example.invalid'],'{}');
 if r->>'status'<>'reserved' or public.cga_mail_recipient_units_24h()<>90 then raise exception 'weighted quota boundary failed';end if;
 begin
  perform public.reserve_portfolio_crm_general_mail('80000000-0000-4000-8000-000000000024',a,'legacy-quota@example.invalid','Legacy','Body',null,'hola@christianarleo.com',array['general']);
  raise exception 'legacy quota bypass';
 exception when raise_exception then if sqlerrm<>'cga_recipient_limit' then raise;end if;end;
end$$;
reset role;
do $$
declare v jsonb:='{"v":1,"sender":"","to":"","subject":"","source":"","rich":false,"signature":"","reply":null,"attempt":null}'::jsonb;
begin
 insert into public.portfolio_crm_drafts values('80000000-0000-4000-8000-000000000010',v);
 update public.portfolio_crm_drafts set payload=v||'{"v":2,"recipient_fields":{"additional_to":"","cc":"copy@example.invalid","bcc":"partial"}}'::jsonb;
 begin
  update public.portfolio_crm_drafts set payload=v||'{"recipient_fields":{"additional_to":"","cc":"copy@example.invalid","bcc":""}}'::jsonb;
  raise exception 'legacy draft smuggling';
 exception when check_violation then null;end;
 begin
  update public.portfolio_crm_drafts set payload=v||'{"v":2,"recipient_fields":{"additional_to":"","cc":[],"bcc":""}}'::jsonb;
  raise exception 'malformed V2 draft';
 exception when check_violation then null;end;
 begin
  update public.portfolio_crm_drafts set payload=v||'{"v":2}'::jsonb;
  raise exception 'missing V2 fields';
 exception when check_violation then null;end;
end$$;
rollback;
select 'CGM20 SQL recipient contract passed';
