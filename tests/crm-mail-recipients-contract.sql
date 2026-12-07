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
end$$;
rollback;
select 'CGM20 SQL recipient contract passed';
