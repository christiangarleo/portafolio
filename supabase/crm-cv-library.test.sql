\set ON_ERROR_STOP on
-- Run after crm-files.test.sql on the same disposable fixture database.
\ir crm-cv-library.review.sql
set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","email":"a@example.invalid"}',false);
insert into public.portfolio_crm_files(id,user_id,name,mime,size,sha,library_kind,library_title)
 values('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000001','cv.pdf','application/pdf',80,repeat('c',64),'general','Marketing');
insert into storage.objects values('cga-mail-files','00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000021');
do $$begin
 if (select count(*) from public.portfolio_crm_files where library_kind is not null)<>1 then raise exception 'library metadata unavailable';end if;
 if exists(select 1 from storage.objects where name like '%000021') then raise exception 'pending PDF readable';end if;
 begin
  insert into public.portfolio_crm_files(id,user_id,name,mime,size,sha,library_kind,library_title)
  values('00000000-0000-4000-8000-000000000022','00000000-0000-4000-8000-000000000001','other.pdf','application/pdf',80,repeat('c',64),'personalizado','Duplicate');
  raise exception 'duplicate accepted';
 exception when unique_violation then null;end;
 begin
  insert into public.portfolio_crm_files(id,user_id,name,mime,size,sha,library_kind,library_title)
  values('00000000-0000-4000-8000-000000000023','00000000-0000-4000-8000-000000000001','logo.png','image/png',80,repeat('d',64),'general','Not a PDF');
  raise exception 'non-PDF accepted';
 exception when check_violation then null;end;
 begin update public.portfolio_crm_files set scan_status='clean' where library_kind is not null;raise exception 'scan spoof';exception when insufficient_privilege then null;end;
 begin update public.portfolio_crm_files set library_kind='personalizado' where library_kind is not null;raise exception 'kind changed';exception when insufficient_privilege then null;end;
 update public.portfolio_crm_files set library_title='Growth',library_archived=true where library_kind is not null;
 if not found then raise exception 'archive failed';end if;
 update public.portfolio_crm_files set library_title='No' where library_kind is null;
 if found then raise exception 'unrelated file changed';end if;
end$$;
reset role;
set role service_role;
update public.portfolio_crm_files set scan_status='clean',scanned_at=now(),scanner_version='fixture',scan_sha=sha where library_kind is not null;
reset role;
set role authenticated;
do $$begin
 if not exists(select 1 from storage.objects where name like '%000021') then raise exception 'clean PDF unavailable';end if;
 if not exists(select 1 from public.portfolio_crm_files where library_title='Growth' and library_archived) then raise exception 'archive metadata lost';end if;
 update public.portfolio_crm_files set library_archived=false where library_kind is not null;
end$$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","email":"b@example.invalid"}',false);
do $$begin
 if exists(select 1 from public.portfolio_crm_files where library_kind is not null) then raise exception 'cross-owner read';end if;
 update public.portfolio_crm_files set library_archived=true where library_kind is not null;
 if found then raise exception 'cross-owner update';end if;
end$$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","email":"wrong@example.invalid"}',false);
do $$begin
 if exists(select 1 from public.portfolio_crm_files where library_kind is not null) then raise exception 'email mismatch read';end if;
 update public.portfolio_crm_files set library_archived=true where library_kind is not null;
 if found then raise exception 'email mismatch update';end if;
end$$;
reset role;
set role anon;
do $$begin
 begin perform library_title from public.portfolio_crm_files;raise exception 'anonymous metadata read';exception when insufficient_privilege then null;end;
 if exists(select 1 from storage.objects where name like '%000021') then raise exception 'anonymous PDF readable';end if;
end$$;
reset role;
select 'PASS CV catalog dedup, owner policy, scan quarantine, archive/restore' as result;
