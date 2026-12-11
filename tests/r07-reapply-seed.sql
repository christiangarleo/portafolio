\set ON_ERROR_STOP on
set role service_role;
do $$
declare r jsonb;
begin
 r:=public.cga_reserve_mail_recipients('94000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','reapply@example.invalid',null,'Reapply synthetic','Original body','general',null,'hola@christianarleo.com',array['clientes'],'{}',array['copy@example.invalid'],array['hidden@example.invalid']);
 if r->>'status'<>'reserved' then raise exception 'reapply seed reservation failed: %',r->>'status';end if;
end$$;
update public.portfolio_crm_mail set status='accepted',accepted_at=clock_timestamp() where id='94000000-0000-4000-8000-000000000001';
reset role;
update public.portfolio_crm_outbound_state set starred_at=clock_timestamp(),archived_at=clock_timestamp() where message_id='94000000-0000-4000-8000-000000000001';
update public.portfolio_crm_inbound_state set starred_at=clock_timestamp() where message_id='20000000-0000-4000-8000-000000000001';
insert into public.portfolio_crm_inbound_category_links(inbound_id,category_id,created_by) values('20000000-0000-4000-8000-000000000001','proyectos','00000000-0000-4000-8000-000000000001');
insert into public.portfolio_crm_file_preferences(user_id,file_id,favorite,tags,last_used_at) values('00000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002',true,array['Synthetic'],clock_timestamp());
update public.portfolio_crm_drafts set payload=payload||'{"v":2,"recipient_fields":{"additional_to":"","cc":"copy@example.invalid","bcc":"hidden@example.invalid"},"categories":["clientes"]}'::jsonb;
insert into public.portfolio_crm_scheduled_mail(id,actor_id,payload,scheduled_at)
values('94000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','{"id":"94000000-0000-4000-8000-000000000002","context":"general","recipient":"","recipient_contract":"multi-v1","primary_recipient":"queue@example.invalid","additional_to":[],"cc":[],"bcc":["hidden-queue@example.invalid"],"sender":"hola@christianarleo.com","subject":"Synthetic queue","body":"Original queue","categories":["clientes"]}'::jsonb,clock_timestamp()+interval '2 hours');

insert into public.portfolio_crm_inbound_personal_tags(user_id,message_id,tags) values('00000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',array['Sintetico']);
insert into public.portfolio_crm_outbound_personal_tags(user_id,message_id,tags) values('00000000-0000-4000-8000-000000000001','94000000-0000-4000-8000-000000000001',array['Sintetico']);

insert into public.portfolio_crm_mailbox_preferences(user_id,page_size,grouped,shortcuts_enabled) values('00000000-0000-4000-8000-000000000001',50,true,true);

-- Persist a minimized reservation in the candidate backup/reapply fixture.
insert into public.portfolio_crm_mail(id,actor_id,recipient,sender,subject,body,context,status,created_at,accepted_at)
values('94000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001',
 'persist-primary@example.invalid','hola@christianarleo.com','Minimize restore fixture','Synthetic restore body','general','accepted',
 clock_timestamp()-interval '40 days',clock_timestamp()-interval '40 days');
insert into public.portfolio_crm_mail_reservation_recipients(message_id,additional_to,cc,bcc)
values('94000000-0000-4000-8000-000000000003','{}',array['persist-copy@example.invalid'],array['persist-hidden@example.invalid']);
update public.portfolio_crm_outbound_state set deleted_at=clock_timestamp()-interval '39 days',
 deleted_by='00000000-0000-4000-8000-000000000001' where message_id='94000000-0000-4000-8000-000000000003';
select cga_mail_private.purge_expired_trash(500);
select cga_mail_private.record_recipient_hold('94000000-0000-4000-8000-000000000003','hold',
 '00000000-0000-4000-8000-000000000001','94100000-0000-4000-8000-000000000001','dispute',clock_timestamp()+interval '1 day');
select cga_mail_private.record_recipient_hold('94000000-0000-4000-8000-000000000003','release',
 '00000000-0000-4000-8000-000000000001','94100000-0000-4000-8000-000000000002',null,null);
select cga_mail_private.minimize_retired_recipients(500);
do $$begin
 if not exists(select 1 from public.portfolio_crm_mail_purge_audit where direction='outbound'
  and message_id='94000000-0000-4000-8000-000000000003' and recipient_units=3 and recipient_minimized_at is not null)
 or not exists(select 1 from public.portfolio_crm_mail where id='94000000-0000-4000-8000-000000000003' and recipient='[Destinatario eliminado]')
 or exists(select 1 from public.portfolio_crm_mail_reservation_recipients where message_id='94000000-0000-4000-8000-000000000003')
 then raise exception 'minimized backup fixture not prepared';end if;
end$$;
