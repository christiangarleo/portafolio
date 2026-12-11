\set ON_ERROR_STOP on
-- Synthetic post-retirement conformance. No provider activation.
begin;
-- Prove missing scheduler catalog fails closed without changing any data.
alter table public.portfolio_crm_scheduled_mail rename to cga_test_scheduler_hidden;
do $$begin
 begin
  perform cga_mail_private.minimize_retired_recipients(100);
  raise exception 'missing scheduler catalog was accepted';
 exception when raise_exception then
  if sqlerrm<>'schedule_catalog_missing' then raise;end if;
 end;
end$$;
alter table public.cga_test_scheduler_hidden rename to portfolio_crm_scheduled_mail;
insert into public.portfolio_crm_mail(id,actor_id,recipient,sender,subject,body,context,status,created_at,accepted_at)
select ('a2400000-0000-4000-8000-00000000000'||i)::uuid,
 '00000000-0000-4000-8000-000000000001',
 'primary-'||i||'@example.invalid','hola@christianarleo.com',
 'Minimize fixture '||i,'Synthetic body '||i,'general',
 case when i=4 then 'uncertain' else 'accepted' end,
 clock_timestamp()-interval '40 days',
 case when i=4 then null when i=5 then clock_timestamp()-interval '1 hour' else clock_timestamp()-interval '40 days' end
from generate_series(1,8) i;
insert into public.portfolio_crm_mail_reservation_recipients(message_id,additional_to,cc,bcc)
select ('a2400000-0000-4000-8000-00000000000'||i)::uuid,
 array['to-'||i||'@example.invalid'],array['cc-'||i||'@example.invalid'],array['bcc-'||i||'@example.invalid']
from generate_series(1,7) i;
update public.portfolio_crm_outbound_state set deleted_at=clock_timestamp()-interval '39 days',
 deleted_by='00000000-0000-4000-8000-000000000001'
where message_id::text like 'a2400000-0000-4000-8000-00000000000%';
insert into public.portfolio_crm_inbound(id,provider_email_id,sender,recipients,subject,body,outbound_id,received_at)
values('a2500000-0000-4000-8000-000000000001','a2600000-0000-4000-8000-000000000001',
 'primary-3@example.invalid',array['hola@christianarleo.com'],'Linked fixture','Synthetic reply',
 'a2400000-0000-4000-8000-000000000003',clock_timestamp()-interval '38 days');
insert into public.portfolio_crm_scheduled_mail(id,actor_id,payload,scheduled_at,status,finished_at)
select ('a2400000-0000-4000-8000-00000000000'||i)::uuid,
 '00000000-0000-4000-8000-000000000001',
 jsonb_build_object('id','a2400000-0000-4000-8000-00000000000'||i,'context','general',
 'recipient','','recipient_contract','multi-v1','primary_recipient','primary-'||i||'@example.invalid',
 'additional_to',jsonb_build_array('to-'||i||'@example.invalid'),'cc',jsonb_build_array('cc-'||i||'@example.invalid'),
 'bcc',jsonb_build_array('bcc-'||i||'@example.invalid'),'subject','Minimize fixture '||i,'body','Synthetic body '||i,
 'sender','hola@christianarleo.com'),
 clock_timestamp()-interval '40 days',case when i=6 then 'accepted' else 'uncertain' end,clock_timestamp()-interval '40 days'
from generate_series(6,7) i;
select cga_mail_private.purge_expired_trash(500);
update public.portfolio_crm_mail_purge_audit set purged_at=clock_timestamp()-interval '31 days'
where direction='outbound' and message_id::text like 'a2400000-0000-4000-8000-00000000000%';

-- Record a real authorized operation, then simulate passage of time only in this fixture.
select cga_mail_private.record_recipient_hold('a2400000-0000-4000-8000-000000000002','hold',
 '00000000-0000-4000-8000-000000000001','a2410000-0000-4000-8000-000000000001','dispute',clock_timestamp()+interval '1 day');
do $cga_hold_checks$begin
 if has_function_privilege('service_role','cga_mail_private.record_recipient_hold(uuid,text,uuid,uuid,text,timestamptz)','EXECUTE')
 or has_table_privilege('authenticated','cga_mail_private.recipient_hold_events','SELECT')
 or has_table_privilege('service_role','cga_mail_private.recipient_hold_events','INSERT') then raise exception 'hold authority exposed';end if;
 begin
  perform cga_mail_private.record_recipient_hold('a2400000-0000-4000-8000-000000000002','hold','00000000-0000-4000-8000-000000000001','a2410000-0000-4000-8000-000000000002','dispute',clock_timestamp()-interval '1 day');
  raise exception 'past review accepted';
 exception when raise_exception then if sqlerrm<>'invalid_hold_review' then raise;end if;end;
 begin
  perform cga_mail_private.record_recipient_hold('a2400000-0000-4000-8000-000000000002','release','00000000-0000-4000-8000-000000000099','a2410000-0000-4000-8000-000000000002',null,null);
  raise exception 'unknown actor accepted';
 exception when raise_exception then if sqlerrm<>'invalid_hold_authority' then raise;end if;end;
end$cga_hold_checks$;
update cga_mail_private.recipient_hold_events set recorded_at=clock_timestamp()-interval '2 days',review_at=clock_timestamp()-interval '1 day'
 where message_id='a2400000-0000-4000-8000-000000000002';

do $$declare r jsonb; before_quota bigint;begin
 if has_function_privilege('anon','cga_mail_private.minimize_retired_recipients(integer)','EXECUTE')
 or has_function_privilege('authenticated','cga_mail_private.minimize_retired_recipients(integer)','EXECUTE')
 or has_function_privilege('service_role','cga_mail_private.minimize_retired_recipients(integer)','EXECUTE') then
  raise exception 'minimization executable by application role';
 end if;
 before_quota:=public.cga_mail_recipient_units_24h();
 r:=cga_mail_private.minimize_retired_recipients(500);
 if (r->>'minimized')::int<3 or (r->>'overdue_unminimized')::int<3 or (r->>'holds_review_due')::int<1 then
  raise exception 'unexpected minimization/overdue/hold counts: %',r;
 end if;
 if exists(select 1 from public.portfolio_crm_mail_reservation_recipients where message_id in
  ('a2400000-0000-4000-8000-000000000001','a2400000-0000-4000-8000-000000000006')) then
  raise exception 'raw snapshot retained';
 end if;
 if (select count(*) from public.portfolio_crm_mail where id in
  ('a2400000-0000-4000-8000-000000000001','a2400000-0000-4000-8000-000000000006','a2400000-0000-4000-8000-000000000008')
  and recipient='[Destinatario eliminado]' and status='accepted')<>3 then raise exception 'primary address or status not minimized correctly';end if;
 if (select count(*) from public.portfolio_crm_mail_purge_audit where direction='outbound'
  and message_id in ('a2400000-0000-4000-8000-000000000001','a2400000-0000-4000-8000-000000000006')
  and recipient_units=4 and recipient_minimized_at is not null)<>2 then raise exception 'minimal evidence missing';end if;
 if not exists(select 1 from public.portfolio_crm_mail_purge_audit where direction='outbound'
  and message_id='a2400000-0000-4000-8000-000000000008' and recipient_units=1 and recipient_minimized_at is not null) then raise exception 'single-recipient evidence missing';end if;
 if (select count(*) from public.portfolio_crm_mail_reservation_recipients where message_id in
  ('a2400000-0000-4000-8000-000000000002','a2400000-0000-4000-8000-000000000003','a2400000-0000-4000-8000-000000000004','a2400000-0000-4000-8000-000000000005','a2400000-0000-4000-8000-000000000007'))<>5 then
  raise exception 'exception, pending, linked, or reconciliation history removed';
 end if;
 if not exists(select 1 from public.portfolio_crm_scheduled_mail where id='a2400000-0000-4000-8000-000000000006'
  and status='accepted' and payload->>'recipient'='[Destinatario eliminado]'
  and payload::text not like '%@example.invalid%' and not (payload ? 'recipient_contract')) then raise exception 'terminal queued copy not minimized';end if;
 if not exists(select 1 from public.portfolio_crm_scheduled_mail where id='a2400000-0000-4000-8000-000000000007'
  and status='uncertain' and payload::text like '%bcc-7@example.invalid%') then raise exception 'uncertain queue copy modified';end if;
 if public.cga_mail_recipient_units_24h()<>before_quota then raise exception 'weighted quota changed';end if;
 r:=cga_mail_private.minimize_retired_recipients(500);
 if (r->>'minimized')::int<>0 then raise exception 'non-idempotent minimization';end if;
end$$;
set role service_role;
do $$declare r jsonb;begin
 r:=public.cga_reserve_mail_recipients('a2400000-0000-4000-8000-000000000001',
 '00000000-0000-4000-8000-000000000001','primary-1@example.invalid',null,
 'Minimize fixture 1','Synthetic body 1','general',null,'hola@christianarleo.com',
 array['general'],array['to-1@example.invalid'],array['cc-1@example.invalid'],array['bcc-1@example.invalid']);
 if r->>'status'<>'conflict' then raise exception 'minimized retired ID reusable: %',r->>'status';end if;
end$$;
-- Service-level writes must not restore a retired recipient copy.
do $cga_rehydration_test$begin
 begin
  insert into public.portfolio_crm_mail_reservation_recipients(message_id,additional_to,cc,bcc)
  values('a2400000-0000-4000-8000-000000000001','{}','{}',array['rehydrated@example.invalid']);
  raise exception 'retired snapshot reinserted';
 exception when raise_exception then if sqlerrm<>'cga_retired_mail_id' then raise;end if;end;
 begin
  update public.portfolio_crm_mail set recipient='rehydrated@example.invalid' where id='a2400000-0000-4000-8000-000000000001';
  raise exception 'retired primary address restored';
 exception when raise_exception then if sqlerrm<>'cga_retired_mail_id' then raise;end if;end;
 begin
  update public.portfolio_crm_scheduled_mail set payload=payload||'{"bcc":["rehydrated@example.invalid"]}'::jsonb
  where id='a2400000-0000-4000-8000-000000000006';
  raise exception 'retired scheduled copy restored';
 exception when raise_exception then if sqlerrm<>'cga_retired_mail_id' then raise;end if;end;
 begin
  insert into public.portfolio_crm_scheduled_mail(id,actor_id,payload,scheduled_at)
  values('a2400000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001',
   '{"id":"a2400000-0000-4000-8000-000000000001","context":"general","recipient":"rehydrated@example.invalid"}',clock_timestamp());
  raise exception 'retired queue copy recreated';
 exception when raise_exception then if sqlerrm<>'cga_retired_mail_id' then raise;end if;end;
end$cga_rehydration_test$;
reset role;
-- A deliberate release of an exception allows minimization on the next run.

select cga_mail_private.record_recipient_hold('a2400000-0000-4000-8000-000000000002','release',
 '00000000-0000-4000-8000-000000000001','a2410000-0000-4000-8000-000000000003',null,null);
do $cga_hold_history$begin
 if (select count(*) from cga_mail_private.recipient_hold_events where message_id='a2400000-0000-4000-8000-000000000002')<>2
 or exists(select 1 from cga_mail_private.active_recipient_holds where message_id='a2400000-0000-4000-8000-000000000002')
 then raise exception 'hold history or release incorrect';end if;
end$cga_hold_history$;
do $$begin
 if (cga_mail_private.minimize_retired_recipients(500)->>'minimized')::int<>1 then raise exception 'hold release did not minimize';end if;
 if exists(select 1 from public.portfolio_crm_mail_reservation_recipients where message_id='a2400000-0000-4000-8000-000000000002') then raise exception 'released snapshot retained';end if;
 if exists(select 1 from cron.job where jobname='cga-crm-mail-trash-purge' and active) then raise exception 'purge activated';end if;
end$$;
rollback;
select 'PASS CCO minimization: raw primary/extra/terminal queue addresses removed, counts and tombstones preserved, audited holds/linked/uncertain/recent retained, no quota drift, replay or rehydration, no activation';
