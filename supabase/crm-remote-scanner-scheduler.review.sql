
-- Scheduler pilot. Requires pg_cron, pg_net, supabase_vault.
-- No long-lived private credential in pg_net: only public anon JWT and one-use QA ticket.
alter table public.portfolio_crm_remote_scan_jobs drop constraint portfolio_crm_remote_scan_jobs_check;
alter table public.portfolio_crm_remote_scan_jobs add constraint portfolio_crm_remote_scan_jobs_source_check check (
 (kind='mail' and source_file_id is not null and source_file_id=file_id and file_id not in ('00000000-0000-4000-8000-000000000001'::uuid,'00000000-0000-4000-8000-000000000003'::uuid)) or
 (kind='qa' and source_file_id is null and file_id in ('00000000-0000-4000-8000-000000000001'::uuid,'00000000-0000-4000-8000-000000000003'::uuid)));
create or replace function public.claim_portfolio_crm_remote_scan()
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
 where f.id not in ('00000000-0000-4000-8000-000000000001'::uuid,'00000000-0000-4000-8000-000000000003'::uuid) and f.scan_status='pending' and f.created_at < now()-interval '1 minute'
 and exists (select 1 from storage.objects o where o.bucket_id='cga-mail-files' and o.name=f.user_id::text||'/'||f.id::text)
 and (j.file_id is null or (j.kind='mail' and j.state in ('leased','retry') and j.attempts<3 and j.due_at<=now()))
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
create or replace function public.finish_portfolio_crm_remote_scan(p_file uuid,p_lease uuid,p_state text,p_sha text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
 if p_state not in ('match','no_match','incomplete','retry') then return false; end if;
 if p_state in ('match','no_match') and not exists (
 select 1 from public.portfolio_crm_files f where f.id=p_file and f.id not in ('00000000-0000-4000-8000-000000000001'::uuid,'00000000-0000-4000-8000-000000000003'::uuid) and f.sha=p_sha
 union all select 1 where p_file in ('00000000-0000-4000-8000-000000000001'::uuid,'00000000-0000-4000-8000-000000000003'::uuid) and p_sha='45367f50af6646a3fb1f1992e2b5803203552094b6071c74e548ad8c20920b2b'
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
create function public.claim_portfolio_crm_remote_scan_cron_qa()
returns table(file_id uuid, size integer, sha text, lease_id uuid)
language plpgsql security invoker set search_path='' as $$
declare fixture constant uuid:='00000000-0000-4000-8000-000000000003'; v_lease uuid:=gen_random_uuid();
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
revoke all on function public.claim_portfolio_crm_remote_scan_cron_qa() from public,anon,authenticated;
grant execute on function public.claim_portfolio_crm_remote_scan_cron_qa() to service_role;
create schema cga_mail_internal;
revoke all on schema cga_mail_internal from public,anon,authenticated;
grant usage on schema cga_mail_internal to service_role;
create table cga_mail_internal.scanner_scheduler (
 singleton boolean primary key default true check(singleton),
 mode text not null default 'off' check(mode in ('off','qa')),
 dispatches integer not null default 0 check(dispatches between 0 and 3),
 ticket_hash bytea, expires_at timestamptz, consumed_at timestamptz,
 last_request_id bigint,last_dispatch_at timestamptz,
 check ((ticket_hash is null)=(expires_at is null))
);
insert into cga_mail_internal.scanner_scheduler(singleton) values(true);
alter table cga_mail_internal.scanner_scheduler enable row level security;
revoke all on cga_mail_internal.scanner_scheduler from public,anon,authenticated,service_role;
grant select,update on cga_mail_internal.scanner_scheduler to service_role;
create function public.consume_portfolio_crm_scanner_dispatch(p_ticket text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
 if p_ticket is null or p_ticket !~ '^[a-f0-9]{64}$' then return false; end if;
 update cga_mail_internal.scanner_scheduler s set consumed_at=now(),ticket_hash=null,expires_at=null
 where s.singleton and s.mode='qa' and s.consumed_at is null and s.expires_at>now()
 and s.ticket_hash=sha256(convert_to(p_ticket,'UTF8'));
 get diagnostics n=row_count;return n=1;
end $$;
revoke all on function public.consume_portfolio_crm_scanner_dispatch(text) from public,anon,authenticated;
grant execute on function public.consume_portfolio_crm_scanner_dispatch(text) to service_role;
-- Future live mode requires separate approval and migration. This helper is read-only.
create function cga_mail_internal.scanner_mail_eligible()
returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from public.portfolio_crm_files f
 left join public.portfolio_crm_remote_scan_jobs j on j.file_id=f.id
 where f.id not in ('00000000-0000-4000-8000-000000000001'::uuid,'00000000-0000-4000-8000-000000000003'::uuid) and f.scan_status='pending' and f.created_at<now()-interval '1 minute'
 and exists(select 1 from storage.objects o where o.bucket_id='cga-mail-files' and o.name=f.user_id::text||'/'||f.id::text)
 and (j.file_id is null or (j.kind='mail' and j.state in ('leased','retry') and j.attempts<3 and j.due_at<=now())));
$$;
revoke all on function cga_mail_internal.scanner_mail_eligible() from public,anon,authenticated;
create function cga_mail_internal.dispatch_scanner()
returns text language plpgsql security invoker set search_path='' as $$
declare s cga_mail_internal.scanner_scheduler%rowtype; gateway text; ticket text; request_id bigint;
begin
 select * into s from cga_mail_internal.scanner_scheduler where singleton for update;
 if not found or s.mode='off' then return 'disabled'; end if;
 if exists(select 1 from public.portfolio_crm_remote_scan_jobs j where j.file_id='00000000-0000-4000-8000-000000000003' and j.state in ('match','no_match','incomplete','exhausted')) then
  update cga_mail_internal.scanner_scheduler set mode='off',ticket_hash=null,expires_at=null where singleton;
  return 'qa_terminal';
 end if;
 if s.last_dispatch_at>now()-interval '4 minutes' then return 'dispatch_in_flight'; end if;
 if s.dispatches>=3 then
  update public.portfolio_crm_remote_scan_jobs j set state='exhausted',lease_id=null,updated_at=now()
  where j.file_id='00000000-0000-4000-8000-000000000003' and j.kind='qa' and j.state='leased' and j.due_at<=now();
  update cga_mail_internal.scanner_scheduler set mode='off',ticket_hash=null,expires_at=null where singleton;
  return 'dispatch_budget_exhausted';
 end if;
 if not exists(select 1 from storage.objects o where o.bucket_id='cga-mail-scanner-qa' and o.name='control.txt')
 or exists(select 1 from public.portfolio_crm_remote_scan_jobs j where j.file_id='00000000-0000-4000-8000-000000000003' and not (j.kind='qa' and j.state in ('leased','retry') and j.attempts<3 and j.due_at<=now())) then return 'idle'; end if;
 select decrypted_secret into gateway from vault.decrypted_secrets where name='cga_scanner_gateway_jwt';
 if gateway is null or gateway !~ '^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$' then return 'gateway_not_configured'; end if;
 ticket:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
 update cga_mail_internal.scanner_scheduler set ticket_hash=sha256(convert_to(ticket,'UTF8')),expires_at=now()+interval '4 minutes',consumed_at=null,dispatches=s.dispatches+1,last_dispatch_at=now() where singleton;
 request_id:=net.http_post(url:='https://gprhevdotoykofrxbufv.supabase.co/functions/v1/portfolio-crm-scanner-worker',
 headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||gateway,'X-CGA-Mode','cron_qa'),
 body:=jsonb_build_object('ticket',ticket),timeout_milliseconds:=135000);
 update cga_mail_internal.scanner_scheduler set last_request_id=request_id where singleton;
 return 'queued';
end $$;
revoke all on function cga_mail_internal.dispatch_scanner() from public,anon,authenticated,service_role;
-- Arm only after verified worker deployment.
