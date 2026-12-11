\set ON_ERROR_STOP on
-- Retention/privacy rehearsal, synthetic only. Apply existing seven-day content rule equally; preserve reservation metadata.
begin;
insert into public.portfolio_crm_mail(id,actor_id,recipient,sender,subject,body,context,status,created_at,accepted_at)
values ('a2100000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','privacy-main@example.invalid','hola@christianarleo.com','Privacy retention fixture','Synthetic retention body','general','accepted',clock_timestamp()-interval '10 days',clock_timestamp()-interval '10 days'),
       ('a2100000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','privacy-control@example.invalid','hola@christianarleo.com','Privacy control fixture','Synthetic control body','general','accepted',clock_timestamp()-interval '10 days',clock_timestamp()-interval '10 days'),
       ('a2100000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001','privacy-thread@example.invalid','hola@christianarleo.com','Privacy thread fixture','Synthetic thread body','general','accepted',clock_timestamp()-interval '10 days',clock_timestamp()-interval '10 days');
insert into public.portfolio_crm_mail_reservation_recipients(message_id,additional_to,cc,bcc)
values ('a2100000-0000-4000-8000-000000000001','{}','{}',array['retention-hidden@example.invalid']),
       ('a2100000-0000-4000-8000-000000000003','{}',array['thread-copy@example.invalid'],array['thread-hidden@example.invalid']);
insert into public.portfolio_crm_inbound(id,provider_email_id,sender,recipients,subject,body,outbound_id,received_at)
values ('a2200000-0000-4000-8000-000000000001','a2300000-0000-4000-8000-000000000001','privacy-thread@example.invalid',array['hola@christianarleo.com'],'Privacy inbound fixture','Synthetic response','a2100000-0000-4000-8000-000000000003',clock_timestamp()-interval '9 days');
update public.portfolio_crm_outbound_state set deleted_at=clock_timestamp()-interval '8 days',deleted_by='00000000-0000-4000-8000-000000000001' where message_id in ('a2100000-0000-4000-8000-000000000001','a2100000-0000-4000-8000-000000000002');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"email":"admin1@example.invalid"}',true);
set role authenticated;
do $$declare r jsonb;begin
 r:=public.cga_mailbox_list_personal('trash',null,null,false,'Privacy retention fixture',30,0,false,null,null,true);
 if (r->>'total')::int<>1 or r::text like '%retention-hidden@example.invalid%' or r::text like '%"bcc"%' then raise exception 'private recipient leaked in trash list';end if;
 r:=public.cga_mailbox_list_personal('sent',null,null,false,'Privacy thread fixture',30,0,true,null,null,true);
 if (r->>'total')::int<>1 or r::text like '%thread-hidden@example.invalid%' or r::text like '%"bcc"%' then raise exception 'private recipient leaked in grouped list';end if;
 r:=public.cga_mailbox_thread('inbound','a2200000-0000-4000-8000-000000000001',50);
 if (r->>'total')::int<>1 or r::text like '%thread-hidden@example.invalid%' or r::text like '%"bcc"%' then raise exception 'private recipient leaked in thread';end if;
 if public.cga_outbound_recipients('a2100000-0000-4000-8000-000000000001')->'bcc' is distinct from '["retention-hidden@example.invalid"]'::jsonb then raise exception 'authorized owner cannot reconcile snapshot';end if;
end$$;
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"email":"admin2@example.invalid"}',true);
set role authenticated;
do $$begin
 if public.cga_outbound_recipients('a2100000-0000-4000-8000-000000000001') is not null then raise exception 'other admin can read expired CCO';end if;
 if public.cga_outbound_recipients('a2100000-0000-4000-8000-000000000003') is not null then raise exception 'other admin can read thread CCO';end if;
end$$;
reset role;
-- Linked history remains protected even after the trash window.
update public.portfolio_crm_outbound_state set deleted_at=clock_timestamp()-interval '8 days',deleted_by='00000000-0000-4000-8000-000000000001' where message_id='a2100000-0000-4000-8000-000000000003';
select cga_mail_private.purge_expired_trash(500);
do $$begin
 if not exists(select 1 from public.portfolio_crm_mail m join public.portfolio_crm_outbound_state s on s.message_id=m.id join public.portfolio_crm_mail_reservation_recipients r on r.message_id=m.id where m.id='a2100000-0000-4000-8000-000000000001' and m.body='[Contenido eliminado]' and m.subject='[Mensaje eliminado]' and s.purged_at is not null and r.bcc=array['retention-hidden@example.invalid']) then raise exception 'CCO content not redacted or immutable reservation changed';end if;
 if not exists(select 1 from public.portfolio_crm_mail m join public.portfolio_crm_outbound_state s on s.message_id=m.id join public.portfolio_crm_mail_reservation_recipients r on r.message_id=m.id where m.id='a2100000-0000-4000-8000-000000000003' and m.body='Synthetic thread body' and s.purged_at is null and r.bcc=array['thread-hidden@example.invalid']) then raise exception 'linked CCO history altered';end if;
 if not exists(select 1 from public.portfolio_crm_mail_purge_audit where direction='outbound' and message_id='a2100000-0000-4000-8000-000000000001') then raise exception 'CCO retirement not audited';end if;
 if not exists(select 1 from public.portfolio_crm_mail m join public.portfolio_crm_outbound_state s on s.message_id=m.id where m.id='a2100000-0000-4000-8000-000000000002' and m.body='[Contenido eliminado]' and s.purged_at is not null) then raise exception 'eligible control did not purge';end if;
 if exists(select 1 from cron.job where jobname='cga-crm-mail-trash-purge' and active) then raise exception 'purge enabled by candidate';end if;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"email":"admin1@example.invalid"}',true);
set role authenticated;
do $$begin
 if public.cga_outbound_recipients('a2100000-0000-4000-8000-000000000001') is not null then raise exception 'retired CCO still visible to browser owner';end if;
 if (public.cga_mailbox_list_personal('trash',null,null,false,'Privacy retention fixture',30,0,false,null,null,true)->>'total')::int<>0 then raise exception 'retired CCO still in trash';end if;
end$$;
reset role;
set role service_role;
do $$declare r jsonb;begin
 r:=public.cga_reserve_mail_recipients('a2100000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','privacy-main@example.invalid',null,'Privacy retention fixture','Synthetic retention body','general',null,'hola@christianarleo.com',array['general'],'{}','{}',array['retention-hidden@example.invalid']);
 if r->>'status'<>'conflict' then raise exception 'retired multi reservation reusable: %',r->>'status';end if;
end$$;
reset role;
rollback;
select 'CCO retention: equal content redaction, immutable snapshot, owner-only live detail, no retired detail or reuse, linked history protected; no activation';
