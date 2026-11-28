\set ON_ERROR_STOP on
-- Isolated PostgreSQL fixture ONLY. No production credentials.
create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
grant usage on schema auth to authenticated,anon;
grant execute on function auth.jwt(),auth.uid() to authenticated,anon;
create table public.portfolio_cv_admins(user_id uuid primary key,approved_email text not null);
alter table public.portfolio_cv_admins enable row level security;
grant select on public.portfolio_cv_admins to authenticated;
create policy fixture_admin on public.portfolio_cv_admins for select to authenticated using(user_id=(select auth.uid()) and lower(approved_email)=lower((select auth.jwt()->>'email')));
insert into auth.users values ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002'),('00000000-0000-4000-8000-000000000003');
insert into public.portfolio_cv_admins values ('00000000-0000-4000-8000-000000000001','a@example.invalid'),('00000000-0000-4000-8000-000000000002','b@example.invalid');
\ir crm-drafts.review.sql
set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","email":"a@example.invalid"}',false);
insert into public.portfolio_crm_drafts(user_id,revision,payload) values('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011','{"v":1,"sender":"hola@christianarleo.com","to":"","subject":"QA","source":"test","rich":false,"signature":"","reply":null,"attempt":null}');
do $$begin
 if (select count(*) from public.portfolio_crm_drafts)<>1 then raise exception 'owner select failed';end if;
 update public.portfolio_crm_drafts set revision='00000000-0000-4000-8000-000000000012' where revision='00000000-0000-4000-8000-000000000011';
 if not found then raise exception 'owner update failed';end if;
 delete from public.portfolio_crm_drafts where revision='00000000-0000-4000-8000-000000000011';
 if found then raise exception 'stale revision delete succeeded';end if;
 begin
  update public.portfolio_crm_drafts set user_id='00000000-0000-4000-8000-000000000002';
  raise exception 'owner reassignment succeeded';
 exception when insufficient_privilege then null;end;
 begin
  update public.portfolio_crm_drafts set payload='{}';
  raise exception 'invalid payload succeeded';
 exception when check_violation then null;end;
end$$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","email":"b@example.invalid"}',false);
do $$begin
 if exists(select 1 from public.portfolio_crm_drafts) then raise exception 'other admin could read draft';end if;
 delete from public.portfolio_crm_drafts;if found then raise exception 'other admin could delete draft';end if;
end$$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000003","email":"c@example.invalid"}',false);
do $$begin
 if exists(select 1 from public.portfolio_crm_drafts) then raise exception 'non-admin could read';end if;
 begin
  insert into public.portfolio_crm_drafts(user_id,revision,payload) values('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000013','{"v":1,"sender":"hola@christianarleo.com","to":"","subject":"QA","source":"test","rich":false,"signature":"","reply":null,"attempt":null}');
  raise exception 'non-admin insert succeeded';
 exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","email":"mismatch@example.invalid"}',false);
do $$begin if exists(select 1 from public.portfolio_crm_drafts) then raise exception 'email mismatch allowed';end if;end$$;
set role anon;
do $$begin
 begin perform 1 from public.portfolio_crm_drafts;raise exception 'anon could read';exception when insufficient_privilege then null;end;
end$$;
reset role;
set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","email":"a@example.invalid"}',false);
do $$begin delete from public.portfolio_crm_drafts where revision='00000000-0000-4000-8000-000000000012';if not found then raise exception 'owner delete failed';end if;end$$;
reset role;
select 'PASS draft RLS, ownership, CAS, constraints and deny anon' as result;
