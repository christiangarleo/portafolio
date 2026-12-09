\set ON_ERROR_STOP on
begin;
-- Reproduce R08 negatives with synthetic addresses; do not change real data.
insert into public.portfolio_crm_recipient_suppressions(address,reason,evidence_id,recorded_by)
values('r08-oppose@example.invalid','opposition','a3100000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001');
do $r08_acl$begin
 if has_table_privilege('authenticated','public.portfolio_crm_recipient_suppressions','SELECT')
 or has_table_privilege('anon','public.portfolio_crm_recipient_suppressions','SELECT')
 or has_table_privilege('service_role','public.portfolio_crm_recipient_suppressions','INSERT')
 or has_table_privilege('service_role','public.portfolio_crm_recipient_suppressions','UPDATE') then raise exception 'suppression data or mutation exposed';end if;
end$r08_acl$;
set role service_role;
do $r08_suppress$declare a uuid:='00000000-0000-4000-8000-000000000001'; r jsonb; before_units bigint;begin
 before_units:=public.cga_mail_recipient_units_24h();
 r:=public.cga_reserve_mail_recipients('a3100000-0000-4000-8000-000000000002',a,'R08-OPPOSE@example.invalid',null,'Suppressed','Body','general',null,'hola@christianarleo.com',array['general'],'{}','{}','{}');
 if r->>'status'<>'contact_blocked' then raise exception 'suppressed primary allowed: %',r;end if;
 r:=public.cga_reserve_mail_recipients('a3100000-0000-4000-8000-000000000003',a,'r08-primary@example.invalid',null,'Suppressed copy','Body','general',null,'hola@christianarleo.com',array['general'],'{}','{}',array['R08-OPPOSE@example.invalid']);
 if r->>'status'<>'contact_blocked' then raise exception 'suppressed CCO allowed: %',r;end if;
 begin
  perform public.reserve_portfolio_crm_general_mail('a3100000-0000-4000-8000-000000000004',a,'r08-oppose@example.invalid','Legacy','Body',null,'hola@christianarleo.com',array['general']);
  raise exception 'legacy suppression bypass';
 exception when raise_exception then if sqlerrm<>'cga_recipient_suppressed' then raise;end if;end;
 if public.cga_mail_recipient_units_24h()<>before_units then raise exception 'blocked addresses charged';end if;
end$r08_suppress$;
reset role;
insert into public.portfolio_crm_inbound(id,provider_email_id,sender,recipients,subject,body,received_at)
values
 ('a3200000-0000-4000-8000-000000000001','a3300000-0000-4000-8000-000000000001','r08-reply@example.invalid',array['hola@christianarleo.com'],'Pending reply','Body',now()-interval '60 days'),
 ('a3200000-0000-4000-8000-000000000002','a3300000-0000-4000-8000-000000000002','r08-control@example.invalid',array['hola@christianarleo.com'],'No reference','Body',now()-interval '60 days'),
 ('a3200000-0000-4000-8000-000000000003','a3300000-0000-4000-8000-000000000003','r08-draft@example.invalid',array['hola@christianarleo.com'],'Draft reference','Body',now()-interval '60 days');
update public.portfolio_crm_inbound_state set deleted_at=now()-interval '59 days',deleted_by='00000000-0000-4000-8000-000000000001'
where message_id::text like 'a3200000-0000-4000-8000-00000000000%';
do $r08_draft$declare a uuid:='00000000-0000-4000-8000-000000000001'; v jsonb:='{"v":1,"sender":"","to":"","subject":"","source":"","rich":false,"signature":"","reply":"a3200000-0000-4000-8000-000000000003","attempt":null}';begin
 update public.portfolio_crm_drafts set payload=payload||jsonb_build_object('reply',v->>'reply') where user_id=a;
 if not found then
  if exists(select 1 from information_schema.columns where table_schema='public' and table_name='portfolio_crm_drafts' and column_name='revision') then
   execute 'insert into public.portfolio_crm_drafts(user_id,revision,payload) values($1,$2,$3)' using a,'a3600000-0000-4000-8000-000000000001'::uuid,v;
  else insert into public.portfolio_crm_drafts(user_id,payload) values(a,v);end if;
 end if;
end$r08_draft$;
insert into public.portfolio_crm_scheduled_mail(id,actor_id,payload,scheduled_at,status,finished_at)
values
 ('a3400000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001',
 '{"id":"a3400000-0000-4000-8000-000000000001","context":"general","recipient_contract":"multi-v1","recipient":"","primary_recipient":"r08-primary@example.invalid","additional_to":[],"cc":[],"bcc":["r08-secret@example.invalid"],"subject":"Cancelled","body":"Private fixture","sender":"hola@christianarleo.com"}',now()-interval '60 days','cancelled',now()-interval '60 days'),
 ('a3400000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001',
 '{"id":"a3400000-0000-4000-8000-000000000002","context":"general","recipient":"r08-reply@example.invalid","in_reply_to":"a3200000-0000-4000-8000-000000000001","subject":"Pending reply","body":"Fixture","sender":"hola@christianarleo.com"}',now()+interval '1 hour','scheduled',null),
 ('a3400000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001',
 '{"id":"a3400000-0000-4000-8000-000000000003","context":"general","recipient":"r08-recent@example.invalid","body":"Recent fixture","sender":"hola@christianarleo.com"}',now()-interval '1 day','failed',now()-interval '1 day'),
 ('a3400000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000001',
 '{"id":"a3400000-0000-4000-8000-000000000004","context":"general","recipient":"r08-uncertain@example.invalid","body":"Uncertain fixture","sender":"hola@christianarleo.com"}',now()-interval '60 days','uncertain',now()-interval '60 days'),
 ('a3400000-0000-4000-8000-000000000006','00000000-0000-4000-8000-000000000001',
 '{"id":"a3400000-0000-4000-8000-000000000006","context":"general","recipient":"r08-failed@example.invalid","body":"Old failed fixture","sender":"hola@christianarleo.com"}',now()-interval '60 days','failed',now()-interval '60 days');
insert into public.portfolio_crm_mail(id,actor_id,recipient,sender,subject,body,context,status,created_at,accepted_at)
values('a3500000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','r08-attachment@example.invalid','hola@christianarleo.com','Attachment',E'[CGA-FILES-V1]\n{"a":[],"b":"Synthetic","f":null}','general','accepted',now()-interval '60 days',now()-interval '60 days');
update public.portfolio_crm_outbound_state set deleted_at=now()-interval '59 days',deleted_by='00000000-0000-4000-8000-000000000001' where message_id='a3500000-0000-4000-8000-000000000001';
select cga_mail_private.purge_expired_trash(500);
do $r08_retention$declare r jsonb;begin
 if (select count(*) from public.portfolio_crm_inbound where id in ('a3200000-0000-4000-8000-000000000001','a3200000-0000-4000-8000-000000000003'))<>2
 or exists(select 1 from public.portfolio_crm_inbound where id='a3200000-0000-4000-8000-000000000002') then raise exception 'pending reply/draft protection or control purge incorrect';end if;
 if not exists(select 1 from public.portfolio_crm_mail where id='a3500000-0000-4000-8000-000000000001' and body like '[CGA-FILES-V1]%') then raise exception 'attachment envelope removed';end if;
 r:=cga_mail_private.minimize_retired_recipients(500);
 if (r->>'queue_minimized')::int<2 then raise exception 'orphan queue not minimized: %',r;end if;
 if (select count(*) from public.portfolio_crm_scheduled_mail where id in ('a3400000-0000-4000-8000-000000000001','a3400000-0000-4000-8000-000000000006')
 and payload->>'recipient'='[Destinatario eliminado]' and payload->>'body'='[Contenido eliminado]'
 and not(payload?'bcc') and payload::text not like '%@example.invalid%')<>2 then raise exception 'orphan queue raw data retained';end if;
 if not exists(select 1 from public.portfolio_crm_mail_purge_audit where direction='outbound' and message_id='a3400000-0000-4000-8000-000000000001' and recipient_units=2 and recipient_minimized_at is not null) then raise exception 'orphan queue tombstone missing';end if;
 if (select count(*) from public.portfolio_crm_scheduled_mail where id in ('a3400000-0000-4000-8000-000000000003','a3400000-0000-4000-8000-000000000004') and payload->>'recipient' like '%@example.invalid')<>2 then raise exception 'recent or uncertain job redacted';end if;
 if (cga_mail_private.minimize_retired_recipients(500)->>'queue_minimized')::int<>0 then raise exception 'queue minimization non-idempotent';end if;
end$r08_retention$;
set role service_role;
do $r08_replay$begin
 begin
  update public.portfolio_crm_scheduled_mail set status='scheduled' where id='a3400000-0000-4000-8000-000000000001';
  raise exception 'retired job reactivated';
 exception when raise_exception then if sqlerrm<>'cga_retired_mail_id' then raise;end if;end;
 begin
  insert into public.portfolio_crm_scheduled_mail(id,actor_id,payload,scheduled_at)
  values('a3400000-0000-4000-8000-000000000005','00000000-0000-4000-8000-000000000001','{"id":"a3400000-0000-4000-8000-000000000005","context":"general","recipient":"r08-control@example.invalid","in_reply_to":"a3200000-0000-4000-8000-000000000002"}',now());
  raise exception 'queue referenced deleted original';
 exception when raise_exception then if sqlerrm<>'cga_invalid_reply' then raise;end if;end;
end$r08_replay$;
reset role;

-- The same explicit hold history protects orphan queue copies, too.
insert into public.portfolio_crm_scheduled_mail(id,actor_id,payload,scheduled_at,status,finished_at)
values('a3800000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001',
 '{"id":"a3800000-0000-4000-8000-000000000001","context":"general","recipient":"held@example.invalid","sender":"hola@christianarleo.com","subject":"Held queue","body":"Synthetic"}',now()-interval '60 days','cancelled',now()-interval '60 days');
select cga_mail_private.record_recipient_hold('a3800000-0000-4000-8000-000000000001','hold',
 '00000000-0000-4000-8000-000000000001','a3810000-0000-4000-8000-000000000001','legal_obligation',clock_timestamp()+interval '1 day');
do $r08_queue_hold$begin
 if (cga_mail_private.minimize_retired_recipients(500)->>'queue_minimized')::int<>0
 or not exists(select 1 from public.portfolio_crm_scheduled_mail where id='a3800000-0000-4000-8000-000000000001' and payload->>'recipient'='held@example.invalid') then raise exception 'queue hold ignored';end if;
end$r08_queue_hold$;
select cga_mail_private.record_recipient_hold('a3800000-0000-4000-8000-000000000001','release',
 '00000000-0000-4000-8000-000000000001','a3810000-0000-4000-8000-000000000002',null,null);
do $r08_queue_release$begin
 if (cga_mail_private.minimize_retired_recipients(500)->>'queue_minimized')::int<>1 then raise exception 'queue hold release failed';end if;
 if (select count(*) from cga_mail_private.recipient_hold_events where message_id='a3800000-0000-4000-8000-000000000001')<>2 then raise exception 'queue hold history lost';end if;
 begin
  perform cga_mail_private.record_recipient_hold('a3800000-0000-4000-8000-000000000001','hold','00000000-0000-4000-8000-000000000001','a3810000-0000-4000-8000-000000000003','dispute',clock_timestamp()+interval '1 day');
  raise exception 'minimized target accepted';
 exception when raise_exception then if sqlerrm<>'invalid_hold_target' then raise;end if;end;
end$r08_queue_release$;

-- An aged ambiguous reservation remains blocked until a terminal result is established.
insert into public.portfolio_crm_mail(id,actor_id,recipient,sender,subject,body,context,status,created_at)
values('a3700000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','r08-aged-primary@example.invalid','hola@christianarleo.com','Ambiguous','Synthetic body','general','uncertain',now()-interval '3 days');
insert into public.portfolio_crm_mail_reservation_recipients(message_id,additional_to,cc,bcc)
values('a3700000-0000-4000-8000-000000000001','{}','{}',array['r08-aged-hidden@example.invalid']);
set role service_role;
do $r08_unsettled$declare a uuid:='00000000-0000-4000-8000-000000000001'; r jsonb; u bigint;begin
 u:=public.cga_mail_recipient_units_24h();
 r:=public.cga_reserve_mail_recipients('a3700000-0000-4000-8000-000000000002',a,'r08-aged-primary@example.invalid',null,'New','Body','general',null,'hola@christianarleo.com',array['general'],'{}','{}','{}');
 if r->>'status'<>'uncertain_previous' then raise exception 'aged primary allowed';end if;
 r:=public.cga_reserve_mail_recipients('a3700000-0000-4000-8000-000000000003',a,'r08-other@example.invalid',null,'New','Body','general',null,'hola@christianarleo.com',array['general'],'{}','{}',array['r08-aged-hidden@example.invalid']);
 if r->>'status'<>'uncertain_previous' then raise exception 'aged hidden address allowed';end if;
 begin
  perform public.reserve_portfolio_crm_general_mail('a3700000-0000-4000-8000-000000000004',a,'r08-aged-primary@example.invalid','New','Body',null,'hola@christianarleo.com',array['general']);
  raise exception 'legacy aged primary allowed';
 exception when raise_exception then if sqlerrm<>'cga_recipient_uncertain' then raise;end if;end;
 begin
  perform public.reserve_portfolio_crm_general_mail('a3700000-0000-4000-8000-000000000005',a,'r08-aged-hidden@example.invalid','New','Body',null,'hola@christianarleo.com',array['general']);
  raise exception 'legacy aged hidden allowed';
 exception when raise_exception then if sqlerrm<>'cga_recipient_uncertain' then raise;end if;end;
 if public.cga_mail_recipient_units_24h()<>u then raise exception 'unresolved block changed quota';end if;
 -- Fixture-only transition; no provider call or production reconciliation.
 update public.portfolio_crm_mail set status='failed' where id='a3700000-0000-4000-8000-000000000001';
 r:=public.cga_reserve_mail_recipients('a3700000-0000-4000-8000-000000000006',a,'r08-aged-primary@example.invalid',null,'New after terminal','Body','general',null,'hola@christianarleo.com',array['general'],'{}','{}','{}');
 if r->>'status'<>'reserved' then raise exception 'terminal settlement still blocked: %',r;end if;
end$r08_unsettled$;
reset role;
rollback;
select 'PASS R08 targeted: aged unresolved primary/CCO blocked until terminal evidence, explicit suppression, legacy path, orphan queue retirement, pending reply/draft and attachment envelope protected, no reactivation';
