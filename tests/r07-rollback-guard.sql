\set ON_ERROR_STOP on
-- Run only on catalog fixture; synthetic IDs only; never invoke provider.
begin;
create schema if not exists cga_mail_schedule_private;
create table if not exists cga_mail_schedule_private.nonce(digest text primary key,expires_at timestamptz not null);
grant usage on schema cga_mail_schedule_private to service_role;
grant select,delete on cga_mail_schedule_private.nonce to service_role;
-- cga_claim_scheduled_mail is loaded separately from the exact repo source.
insert into public.portfolio_crm_schedule_control(id,enabled) values(true,false) on conflict(id) do update set enabled=false;
insert into public.portfolio_crm_scheduled_mail(id,actor_id,payload,scheduled_at)
values('92000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','{"id":"92000000-0000-4000-8000-000000000001","context":"general","recipient":"","recipient_contract":"multi-v1","primary_recipient":"main@example.invalid","additional_to":[],"cc":[],"bcc":["hidden@example.invalid"],"sender":"hola@christianarleo.com","subject":"Rollback fixture","body":"Body","categories":["clientes"]}'::jsonb,clock_timestamp()-interval '5 minutes');
update public.portfolio_crm_drafts set payload=payload||'{"v":2,"recipient_fields":{"additional_to":"","cc":"","bcc":"hidden@example.invalid"},"categories":["clientes"]}'::jsonb;
insert into cga_mail_schedule_private.nonce values(encode(sha256(convert_to(repeat('a',64),'UTF8')),'hex'),clock_timestamp()+interval '2 minutes');
set role service_role;
do $$begin
 if public.cga_claim_scheduled_mail(repeat('a',64)) is not null then raise exception 'paused queue allowed claim';end if;
end$$;
reset role;
do $$begin
 if (select status from public.portfolio_crm_scheduled_mail where id='92000000-0000-4000-8000-000000000001')<>'scheduled' then raise exception 'rollback pause modified queue';end if;
 if (select payload->'recipient_fields'->>'bcc' from public.portfolio_crm_drafts limit 1)<>'hidden@example.invalid' then raise exception 'rollback pause modified draft';end if;
end$$;
-- psql checks the exact review-only gate below.
\i /tmp/r07-gate.sql
-- Neither enabled scheduler nor absent control is a certified pause.
update public.portfolio_crm_schedule_control set enabled=true;
\i /tmp/r07-gate.sql
delete from public.portfolio_crm_schedule_control;
\i /tmp/r07-gate.sql
rollback;
select 'R07 rollback pause preserves synthetic V2 draft and queue';
