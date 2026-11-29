\set ON_ERROR_STOP on
-- Reuse isolated owner, RLS and quarantine fixtures.
\ir crm-files.test.sql
create table public.portfolio_crm_inbound(id uuid primary key);
alter table public.portfolio_crm_inbound enable row level security;
grant select on public.portfolio_crm_inbound to authenticated;
create policy fixture_inbound on public.portfolio_crm_inbound for select to authenticated
 using(exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email'))));
insert into public.portfolio_crm_inbound values ('00000000-0000-4000-8000-000000000021');
insert into public.portfolio_crm_files(id,user_id,name,mime,size,sha) values('00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000001','fixture.pdf','application/pdf',5,repeat('b',64));
insert into storage.objects values('cga-mail-files','00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000012');
\ir crm-inbound-attachments.review.sql
set role service_role;
insert into public.portfolio_crm_inbound_attachments(inbound_id,provider_attachment_id,file_id) values('00000000-0000-4000-8000-000000000021','fixture-attachment','00000000-0000-4000-8000-000000000012');
do $$begin
 begin
 insert into public.portfolio_crm_inbound_attachments(inbound_id,provider_attachment_id,file_id) values('00000000-0000-4000-8000-000000000021','fixture-attachment','00000000-0000-4000-8000-000000000011');
 raise exception 'duplicate provider attachment accepted';
 exception when unique_violation then null;end;
end$$;
reset role;
set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","email":"a@example.invalid"}',false);
do $$begin
 if (select count(*) from public.portfolio_crm_inbound_attachments)<>1 then raise exception 'owner cannot see attachment metadata';end if;
 if exists(select 1 from storage.objects where name like '%000000000012') then raise exception 'pending attachment readable';end if;
 begin
 insert into public.portfolio_crm_inbound_attachments(inbound_id,provider_attachment_id,file_id) values('00000000-0000-4000-8000-000000000021','forged','00000000-0000-4000-8000-000000000011');
 raise exception 'client linked arbitrary file';
 exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","email":"b@example.invalid"}',false);
do $$begin
 if not exists(select 1 from public.portfolio_crm_inbound) then raise exception 'fixture must allow other admin message access';end if;
 if exists(select 1 from public.portfolio_crm_inbound_attachments) then raise exception 'other admin accessed owner attachment';end if;
end$$;
reset role;
set role service_role;
update public.portfolio_crm_files set scan_status='clean',scanned_at=now(),scanner_version='fixture',scan_sha=sha where id='00000000-0000-4000-8000-000000000012';
reset role;
set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","email":"a@example.invalid"}',false);
do $$begin
 if not exists(select 1 from storage.objects where name like '%000000000012') then raise exception 'clean attachment not readable';end if;
end$$;
set role anon;
do $$begin
 begin perform count(*) from public.portfolio_crm_inbound_attachments;raise exception 'anonymous access';exception when insufficient_privilege then null;end;
end$$;
reset role;
select 'PASS inbound attachment association, duplicate protection, owner isolation and quarantine' as result;
