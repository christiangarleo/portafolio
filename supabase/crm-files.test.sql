\set ON_ERROR_STOP on
-- Standalone PostgreSQL fixture. Simulated storage schema, never real data.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create schema storage;
create table auth.users(id uuid primary key);
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
grant usage on schema auth,storage to authenticated,anon;
grant execute on function auth.jwt(),auth.uid() to authenticated,anon;
create table public.portfolio_cv_admins(user_id uuid primary key,approved_email text not null);
alter table public.portfolio_cv_admins enable row level security;
grant select on public.portfolio_cv_admins to authenticated;
create policy fixture_admin on public.portfolio_cv_admins for select to authenticated using(user_id=(select auth.uid()) and lower(approved_email)=lower((select auth.jwt()->>'email')));
insert into auth.users values ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002'),('00000000-0000-4000-8000-000000000003');
insert into public.portfolio_cv_admins values ('00000000-0000-4000-8000-000000000001','a@example.invalid'),('00000000-0000-4000-8000-000000000002','b@example.invalid');
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(bucket_id text references storage.buckets(id),name text,primary key(bucket_id,name));
alter table storage.objects enable row level security;
grant select,insert,update,delete on storage.objects to authenticated,anon;
-- Deliberately broad unrelated policies: restrictive ceilings must still hold.
create policy fixture_broad on storage.objects for all to authenticated,anon using(true) with check(true);
\ir crm-files.review.sql
insert into storage.buckets values('other','other',false,null,null);
set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","email":"a@example.invalid"}',false);
insert into public.portfolio_crm_files(id,user_id,name,mime,size,sha,reusable) values('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000001','logo.png','image/png',50,repeat('a',64),true);
insert into storage.objects values('cga-mail-files','00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000011');
insert into storage.objects values('other','unrelated');
do $$begin
 if (select count(*) from public.portfolio_crm_files)<>1 then raise exception 'owner metadata read failed';end if;
 if exists(select 1 from storage.objects where bucket_id='cga-mail-files') then raise exception 'quarantine readable';end if;
 begin update public.portfolio_crm_files set scan_status='clean';raise exception 'client forged scan';exception when insufficient_privilege then null;end;
 update storage.objects set name='renamed' where bucket_id='cga-mail-files';if found then raise exception 'immutable object updated';end if;
 delete from storage.objects where bucket_id='cga-mail-files';if found then raise exception 'immutable object deleted';end if;
 begin
  update public.portfolio_crm_files set name='changed.png';
  raise exception 'immutable metadata updated';
 exception when insufficient_privilege then null;end;
 begin
  insert into storage.objects values('cga-mail-files','arbitrary');
  raise exception 'arbitrary path accepted';
 exception when insufficient_privilege then null;end;
 if not exists(select 1 from storage.objects where bucket_id='other') then raise exception 'unrelated policy broken';end if;
end$$;
reset role;
set role service_role;
update public.portfolio_crm_files set scan_status='clean',scanned_at=now(),scanner_version='fixture',scan_sha=sha;
reset role;
set role authenticated;
do $$begin if (select count(*) from storage.objects where bucket_id='cga-mail-files')<>1 then raise exception 'clean file not readable';end if;end$$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","email":"b@example.invalid"}',false);
do $$begin
 if exists(select 1 from public.portfolio_crm_files) or exists(select 1 from storage.objects where bucket_id='cga-mail-files') then raise exception 'other admin can read';end if;
 begin
  insert into storage.objects values('cga-mail-files','00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000011');
  raise exception 'other admin write accepted';
 exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000003","email":"c@example.invalid"}',false);
do $$begin
 begin
  insert into public.portfolio_crm_files(id,user_id,name,mime,size,sha) values('00000000-0000-4000-8000-000000000013','00000000-0000-4000-8000-000000000003','a.pdf','application/pdf',5,repeat('b',64));
  raise exception 'non-admin metadata insert';
 exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","email":"wrong@example.invalid"}',false);
do $$begin if exists(select 1 from storage.objects where bucket_id='cga-mail-files') then raise exception 'mismatched email accepted';end if;end$$;
set role anon;
do $$begin if exists(select 1 from storage.objects where bucket_id='cga-mail-files') then raise exception 'anonymous read';end if;end$$;
reset role;
select 'PASS files RLS, quarantine, trusted scan release, immutable owner path and restrictive ceilings' as result;
