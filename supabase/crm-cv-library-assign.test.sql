\set ON_ERROR_STOP on
-- Run after crm-files.test.sql and crm-cv-library.test.sql in disposable DB.
create table public.portfolio_cv_documents(
 id uuid primary key default gen_random_uuid(), company_name text not null,ruc varchar(64) not null,role_name text not null,storage_path text not null unique,original_filename text not null,is_main boolean not null default true,is_active boolean not null default true,expires_at timestamptz,created_at timestamptz default now(),application_status text not null default 'preparado');
create table public.portfolio_cv_leads(id uuid primary key,ruc varchar(64),company_name text,position_or_project text,cv_document_id uuid references public.portfolio_cv_documents(id) on delete set null);
alter table public.portfolio_cv_documents enable row level security;
alter table public.portfolio_cv_leads enable row level security;
grant select,insert,update,delete on public.portfolio_cv_documents to authenticated;
grant select,update on public.portfolio_cv_leads to authenticated;
create policy admin_docs on public.portfolio_cv_documents to authenticated using(exists(select 1 from public.portfolio_cv_admins a where a.user_id=auth.uid()));
create policy admin_leads on public.portfolio_cv_leads to authenticated using(exists(select 1 from public.portfolio_cv_admins a where a.user_id=auth.uid()));
insert into public.portfolio_cv_leads(id,ruc,company_name,position_or_project) values
 ('00000000-0000-4000-8000-000000000031','QA-A','QA A','Growth'),
 ('00000000-0000-4000-8000-000000000032','QA-B','QA B','Growth');
\ir crm-cv-library-assign.review.sql
set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","email":"a@example.invalid"}',false);
do $$declare a uuid;b uuid;again uuid;f uuid:='00000000-0000-4000-8000-000000000021';begin
 a:=public.assign_portfolio_library_cv('00000000-0000-4000-8000-000000000031',f);
 b:=public.assign_portfolio_library_cv('00000000-0000-4000-8000-000000000032',f);
 again:=public.assign_portfolio_library_cv('00000000-0000-4000-8000-000000000031',f);
 if a=b or a<>again then raise exception 'assignment identity or idempotency';end if;
 if (select count(*) from public.portfolio_cv_documents where library_file_id=f and storage_path is null)<>2 then raise exception 'reference count';end if;
 if (select count(*) from public.portfolio_cv_leads where cv_document_id in (a,b))<>2 then raise exception 'lead linkage';end if;
 if (select count(*) from storage.objects where name like '%000021')<>1 then raise exception 'object duplication';end if;
 begin insert into public.portfolio_cv_documents(company_name,ruc,role_name,original_filename,storage_path,library_file_id) values('QA','QA','CV','x.pdf','legacy',f);raise exception 'double source';exception when check_violation then null;end;
 update public.portfolio_crm_files set library_archived=true where id=f;
 begin perform public.assign_portfolio_library_cv('00000000-0000-4000-8000-000000000031',f);raise exception 'archived assignment';exception when insufficient_privilege then null;end;
 update public.portfolio_crm_files set library_archived=false where id=f;
 delete from public.portfolio_cv_documents where id=a;
 if not exists(select 1 from public.portfolio_crm_files where id=f) or not exists(select 1 from storage.objects where name like '%000021') then raise exception 'source deleted';end if;
 insert into public.portfolio_cv_documents(company_name,ruc,role_name,original_filename,storage_path) values('QA legacy','QA-C','CV','legacy.pdf','companies/legacy.pdf');
end$$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","email":"b@example.invalid"}',false);
do $$begin
 if exists(select 1 from public.portfolio_cv_documents where library_file_id is not null) then raise exception 'cross owner reference visible';end if;
 begin perform public.assign_portfolio_library_cv('00000000-0000-4000-8000-000000000032','00000000-0000-4000-8000-000000000021');raise exception 'foreign CV assigned';exception when insufficient_privilege then null;end;
end$$;
reset role;
set role anon;
do $$begin
 begin perform public.assign_portfolio_library_cv('00000000-0000-4000-8000-000000000032','00000000-0000-4000-8000-000000000021');raise exception 'anon RPC';exception when insufficient_privilege then null;end;
end$$;
reset role;
select 'PASS library company references, idempotency, owner scope, archive guard, legacy compatibility, unlink without deleting bytes' result;
