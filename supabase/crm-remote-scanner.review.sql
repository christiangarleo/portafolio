-- Reviewed additive migration; real processing remains hard-disabled.
create table public.portfolio_crm_remote_scan_jobs (
 file_id uuid primary key,
 source_file_id uuid references public.portfolio_crm_files(id) on delete cascade,
 kind text not null default 'mail' check (kind in ('mail','qa')),
 check ((kind='mail' and source_file_id is not null and source_file_id=file_id and file_id<>'00000000-0000-4000-8000-000000000001'::uuid) or (kind='qa' and source_file_id is null and file_id='00000000-0000-4000-8000-000000000001'::uuid)),
 attempts integer not null check (attempts between 1 and 3),
 state text not null check (state in ('leased','retry','match','no_match','incomplete','exhausted')),
 lease_id uuid,
 due_at timestamptz not null,
 result_sha text check (result_sha is null or result_sha ~ '^[0-9a-f]{64}$'),
 scanner_version text check (scanner_version is null or scanner_version = '0.1.0-pilot'),
 updated_at timestamptz not null default now(),
 check ((state='leased') = (lease_id is not null)),
 check ((state in ('match','no_match')) = (result_sha is not null and scanner_version is not null))
);
alter table public.portfolio_crm_remote_scan_jobs enable row level security;
revoke all on public.portfolio_crm_remote_scan_jobs from public, anon, authenticated, service_role;
grant select, insert, update on public.portfolio_crm_remote_scan_jobs to service_role;

-- Locks the authoritative file before claiming a single job. No file names or mail text returned.
create function public.claim_portfolio_crm_remote_scan()
returns table(file_id uuid, user_id uuid, size integer, sha text, lease_id uuid)
language plpgsql security invoker set search_path = '' as $$
declare v_file public.portfolio_crm_files%rowtype; v_lease uuid;
begin
 update public.portfolio_crm_remote_scan_jobs j
 set state='exhausted',lease_id=null,updated_at=now()
 where j.kind='mail' and j.state='leased' and j.attempts=3 and j.due_at<=now();
 select f.* into v_file
 from public.portfolio_crm_files f
 left join public.portfolio_crm_remote_scan_jobs j on j.file_id=f.id
 where f.id<>'00000000-0000-4000-8000-000000000001'::uuid and f.scan_status='pending' and f.created_at < now()-interval '1 minute'
 and exists (select 1 from storage.objects o where o.bucket_id='cga-mail-files' and o.name=f.user_id::text||'/'||f.id::text)
 and (j.file_id is null or (j.state in ('leased','retry') and j.attempts<3 and j.due_at<=now()))
 order by f.created_at,f.id limit 1 for update of f skip locked;
 if not found then return; end if;
 v_lease:=gen_random_uuid();
 insert into public.portfolio_crm_remote_scan_jobs as j(file_id,source_file_id,attempts,state,lease_id,due_at)
 values(v_file.id,v_file.id,1,'leased',v_lease,now()+interval '4 minutes')
 on conflict on constraint portfolio_crm_remote_scan_jobs_pkey do update
 set attempts=j.attempts+1,state='leased',lease_id=v_lease,due_at=now()+interval '4 minutes',
 result_sha=null,scanner_version=null,updated_at=now()
 where j.kind='mail' and j.attempts<3 and j.state in ('leased','retry') and j.due_at<=now();
 if found then return query select v_file.id,v_file.user_id,v_file.size,v_file.sha,v_lease; end if;
end $$;
revoke all on function public.claim_portfolio_crm_remote_scan() from public,anon,authenticated;
grant execute on function public.claim_portfolio_crm_remote_scan() to service_role;

create function public.finish_portfolio_crm_remote_scan(p_file uuid,p_lease uuid,p_state text,p_sha text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
 if p_state not in ('match','no_match','incomplete','retry') then return false; end if;
 if p_state in ('match','no_match') and not exists (
 select 1 from public.portfolio_crm_files f where f.id=p_file and f.id<>'00000000-0000-4000-8000-000000000001'::uuid and f.sha=p_sha
 union all select 1 where p_file='00000000-0000-4000-8000-000000000001'::uuid and p_sha='45367f50af6646a3fb1f1992e2b5803203552094b6071c74e548ad8c20920b2b'
 ) then return false; end if;
 update public.portfolio_crm_remote_scan_jobs j
 set state=case when p_state='retry' and j.attempts>=3 then 'exhausted' else p_state end,
 lease_id=null,
 due_at=case when p_state='retry' then now()+make_interval(mins=>5*j.attempts) else now() end,
 result_sha=case when p_state in ('match','no_match') then p_sha else null end,
 scanner_version=case when p_state in ('match','no_match') then '0.1.0-pilot' else null end,
 updated_at=now()
 where j.file_id=p_file and j.lease_id=p_lease and j.state='leased' and j.due_at>now();
 get diagnostics n=row_count;
 return n=1;
end $$;
revoke all on function public.finish_portfolio_crm_remote_scan(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.finish_portfolio_crm_remote_scan(uuid,uuid,text,text) to service_role;
-- Fixed, isolated fixture. No CRM metadata row or real object is selected.
create function public.claim_portfolio_crm_remote_scan_qa()
returns table(file_id uuid, size integer, sha text, lease_id uuid)
language plpgsql security invoker set search_path='' as $$
declare fixture constant uuid:='00000000-0000-4000-8000-000000000001'; v_lease uuid:=gen_random_uuid();
begin
 update public.portfolio_crm_remote_scan_jobs j set state='exhausted',lease_id=null,updated_at=now()
 where j.file_id=fixture and j.kind='qa' and j.state='leased' and j.attempts=3 and j.due_at<=now();
 if not exists(select 1 from storage.objects o where o.bucket_id='cga-mail-scanner-qa' and o.name='control.txt') then return; end if;
 insert into public.portfolio_crm_remote_scan_jobs as j(file_id,kind,attempts,state,lease_id,due_at)
 values(fixture,'qa',1,'leased',v_lease,now()+interval '4 minutes')
 on conflict on constraint portfolio_crm_remote_scan_jobs_pkey do update
 set attempts=j.attempts+1,state='leased',lease_id=v_lease,due_at=now()+interval '4 minutes',
 result_sha=null,scanner_version=null,updated_at=now()
 where j.kind='qa' and j.attempts<3 and j.state in ('leased','retry') and j.due_at<=now();
 if found then return query select fixture,21,'45367f50af6646a3fb1f1992e2b5803203552094b6071c74e548ad8c20920b2b'::text,v_lease; end if;
end $$;
revoke all on function public.claim_portfolio_crm_remote_scan_qa() from public,anon,authenticated;
grant execute on function public.claim_portfolio_crm_remote_scan_qa() to service_role;

-- Restrictive rules affect only the dedicated synthetic bucket.
create policy "CGA scanner QA objects isolation" on storage.objects as restrictive for all to anon, authenticated using (bucket_id <> 'cga-mail-scanner-qa') with check (bucket_id <> 'cga-mail-scanner-qa');
create policy "CGA scanner QA bucket isolation" on storage.buckets as restrictive for all to anon, authenticated using (id <> 'cga-mail-scanner-qa') with check (id <> 'cga-mail-scanner-qa');
