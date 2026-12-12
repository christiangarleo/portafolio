\set ON_ERROR_STOP on
-- Isolated PostgreSQL fixture ONLY. No production credentials.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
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
\ir crm-mail-profile.review.sql
set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","email":"a@example.invalid"}',false);
insert into public.cga_mail_profiles values ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011','Nombre A','Nombre B','correo@christianarleo.com','data:image/jpeg;base64,/9j/AA==');
do $$begin
 if (select count(*) from public.cga_mail_profiles)<>1 then raise exception 'owner select failed'; end if;
 update public.cga_mail_profiles set photo=null, revision='00000000-0000-4000-8000-000000000012' where revision='00000000-0000-4000-8000-000000000011';
 if not found then raise exception 'owner update failed';end if;
 update public.cga_mail_profiles set name_hola='Stale' where revision='00000000-0000-4000-8000-000000000011';
 if found then raise exception 'stale revision succeeded';end if;
 begin update public.cga_mail_profiles set user_id='00000000-0000-4000-8000-000000000002';raise exception 'owner reassignment';exception when insufficient_privilege then null;end;
 begin update public.cga_mail_profiles set default_sender='bad@example.invalid';raise exception 'invalid sender accepted';exception when check_violation then null;end;
 begin update public.cga_mail_profiles set name_hola=E'x\r\nBcc: a@example.invalid';raise exception 'header injection accepted';exception when check_violation then null;end;
 begin update public.cga_mail_profiles set photo='data:image/svg+xml;base64,AAAA';raise exception 'invalid photo accepted';exception when check_violation then null;end;
 begin delete from public.cga_mail_profiles;raise exception 'delete privilege';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","email":"b@example.invalid"}',false);
do $$begin if exists(select 1 from public.cga_mail_profiles) then raise exception 'cross-owner read';end if;update public.cga_mail_profiles set name_hola='Other';if found then raise exception 'cross-owner write';end if;end$$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000003","email":"c@example.invalid"}',false);
do $$begin
 if exists(select 1 from public.cga_mail_profiles) then raise exception 'non-admin read';end if;
 begin insert into public.cga_mail_profiles values ('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000013','A','B','hola@christianarleo.com',null);raise exception 'non-admin insert';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","email":"mismatch@example.invalid"}',false);
do $$begin if exists(select 1 from public.cga_mail_profiles) then raise exception 'email mismatch';end if;end$$;
set role anon;
do $$begin begin perform 1 from public.cga_mail_profiles;raise exception 'anon read';exception when insufficient_privilege then null;end;end$$;
reset role;
select 'PASS profile persistence, CAS, RLS, bounds and fixed identities' as result;
