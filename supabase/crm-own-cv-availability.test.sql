-- Run after migration, in a transaction. Metadata-only synthetic fixtures, rollback.
begin;
do $$begin
 if (select count(*) from public.portfolio_cv_admins)<>1 then raise exception 'Expected one admin';end if;
end$$;
insert into public.portfolio_crm_files(id,user_id,name,mime,size,sha,library_kind,library_title)
select ('b8b10000-0000-4000-8000-00000000000'||v.n)::uuid,a.user_id,'qa.pdf',v.mime,80,repeat(v.n,64),v.kind,case when v.kind is not null then 'QA' end
from public.portfolio_cv_admins a cross join (values ('1','application/pdf','general'),('2','application/pdf','personalizado'),('3','application/pdf','otro'),('4','application/pdf',null),('5','application/zip',null)) v(n,mime,kind);
do $$begin
 if (select count(*) from public.portfolio_crm_files where id::text like 'b8b10000-0000-4000-8000-00000000000%' and usage_eligible)<>2 then raise exception 'Own CV policy mismatch';end if;
 if exists(select 1 from public.portfolio_crm_files where id::text like 'b8b10000-0000-4000-8000-00000000000%' and (scan_status<>'pending' or scan_sha is not null)) then raise exception 'Scan result changed';end if;
end$$;
update public.portfolio_crm_files set scan_status='infected',scanned_at=now(),scanner_version='qa-fixture',scan_sha=sha where id='b8b10000-0000-4000-8000-000000000001';
update public.portfolio_crm_files set scan_status='error',scanned_at=now(),scanner_version='qa-fixture',scan_sha=sha where id='b8b10000-0000-4000-8000-000000000002';
do $$begin
 if exists(select 1 from public.portfolio_crm_files where id::text like 'b8b10000-0000-4000-8000-00000000000%' and usage_eligible) then raise exception 'Blocked or third party accepted';end if;
 if has_column_privilege('authenticated','public.portfolio_crm_files','usage_eligible','UPDATE') or has_column_privilege('authenticated','public.portfolio_crm_files','usage_eligible','INSERT') then raise exception 'Client can forge usage eligibility';end if;
end$$;
rollback;
