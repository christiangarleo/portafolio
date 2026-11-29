\set ON_ERROR_STOP on
do $$begin if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin;end if;end$$;
do $$begin if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin;end if;end$$;
do $$begin if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin;end if;end$$;
create table public.portfolio_cv_admins(user_id uuid primary key);
create table public.portfolio_cv_leads(id uuid primary key,email text,decision_status text,contact_preference text,contact_override_at timestamptz);
create table public.portfolio_crm_inbound(id uuid primary key,sender text,recipients text[]);
create table public.portfolio_crm_mail(id uuid primary key,lead_id uuid,actor_id uuid,recipient text,sender text,subject text,body text,context text,in_reply_to uuid,status text default 'pending',created_at timestamptz default now());
grant select on public.portfolio_cv_admins,public.portfolio_cv_leads,public.portfolio_crm_inbound to service_role;
grant select,insert,update on public.portfolio_crm_mail to service_role;
insert into public.portfolio_cv_admins values('00000000-0000-4000-8000-000000000001');
insert into public.portfolio_cv_leads values('00000000-0000-4000-8000-000000000011','qa@example.invalid','pendiente','empresa_contacta',null);
insert into public.portfolio_crm_inbound values('00000000-0000-4000-8000-000000000012','reply@example.invalid',array['correo@christianarleo.com']);
\ir crm-mail-independent.review.sql
do $$begin
 if has_function_privilege('anon','public.reserve_portfolio_crm_general_mail(uuid,uuid,text,text,text,uuid,text)','EXECUTE') or has_function_privilege('authenticated','public.reserve_portfolio_crm_general_mail(uuid,uuid,text,text,text,uuid,text)','EXECUTE') then raise exception 'RPC exposed';end if;
end$$;
set role service_role;
do $$
declare a uuid:='00000000-0000-4000-8000-000000000001';m uuid:='00000000-0000-4000-8000-000000000021';r jsonb;
begin
 r:=public.reserve_portfolio_crm_general_mail(m,a,'qa@example.invalid','QA','General correspondence',null,'hola@christianarleo.com');
 if r->>'status'<>'reserved' then raise exception 'general mail blocked by labor decision: %',r;end if;
 if (select lead_id from public.portfolio_crm_mail where id=m) is distinct from '00000000-0000-4000-8000-000000000011'::uuid then raise exception 'context lost';end if;
 if (select decision_status from public.portfolio_cv_leads where email='qa@example.invalid')<>'pendiente' then raise exception 'decision changed';end if;
 r:=public.reserve_portfolio_crm_general_mail(m,a,'qa@example.invalid','QA','General correspondence',null,'hola@christianarleo.com');
 if r->>'status'<>'pending' or r->>'existing'<>'true' then raise exception 'idempotency lost';end if;
 r:=public.reserve_portfolio_crm_general_mail(m,a,'qa@example.invalid','QA','different body',null,'hola@christianarleo.com');
 if r->>'status'<>'conflict' then raise exception 'payload conflict lost';end if;
 r:=public.reserve_portfolio_crm_general_mail(gen_random_uuid(),a,'qa@example.invalid','Other','General correspondence',null,'hola@christianarleo.com');
 if r->>'status'<>'uncertain_previous' then raise exception 'uncertain guard lost';end if;
 update public.portfolio_crm_mail set status='accepted' where id=m;
 r:=public.reserve_portfolio_crm_general_mail(gen_random_uuid(),a,'qa@example.invalid','QA','General correspondence',null,'hola@christianarleo.com');
 if r->>'status'<>'duplicate' then raise exception 'duplicate guard lost';end if;
 r:=public.reserve_portfolio_crm_general_mail(gen_random_uuid(),a,'reply@example.invalid','Reply','QA','00000000-0000-4000-8000-000000000012','hola@christianarleo.com');
 if r->>'status'<>'sender_mismatch' then raise exception 'reply alias guard lost';end if;
 r:=public.reserve_portfolio_crm_general_mail(gen_random_uuid(),a,'new@example.invalid','QA','QA',null,'hola@christianarleo.com');
 if r->>'status'<>'reserved' then raise exception 'unassociated recipient blocked';end if;
 r:=public.reserve_portfolio_crm_general_mail(gen_random_uuid(),a,'new@example.invalid','QA','QA',null,'wrong@example.invalid');
 if r->>'status'<>'invalid_sender' then raise exception 'sender guard lost';end if;
 r:=public.reserve_portfolio_crm_general_mail(gen_random_uuid(),gen_random_uuid(),'new@example.invalid','QA','QA',null,'hola@christianarleo.com');
 if r->>'status'<>'forbidden' then raise exception 'admin guard lost';end if;
end$$;
reset role;
select 'PASS independent general mail, context preservation, duplicate and auth guards' as result;
