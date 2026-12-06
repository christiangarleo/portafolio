\set ON_ERROR_STOP on
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
create function auth.jwt() returns jsonb language sql stable as $$
 select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb
$$;
grant usage on schema auth to authenticated,service_role;
grant execute on function auth.uid(),auth.jwt() to authenticated,service_role;
create schema cron;
create table cron.job(jobid bigserial primary key,jobname text unique,schedule text,command text,active boolean default true,username text default current_user);
create function cron.schedule(job_name text,schedule text,command text) returns bigint language plpgsql as $$
declare id bigint;
begin insert into cron.job(jobname,schedule,command) values(job_name,schedule,command) returning jobid into id;return id;end$$;
create table public.portfolio_cv_admins(user_id uuid primary key,approved_email text not null);
create table public.portfolio_crm_inbound(
 id uuid primary key,provider_email_id text unique,sender text not null,recipients text[] not null default '{}',
 subject text,body text,lead_id uuid,outbound_id uuid,received_at timestamptz not null default now(),read_at timestamptz
);
create table public.portfolio_crm_mail(
 id uuid primary key,actor_id uuid,lead_id uuid,recipient text not null,sender text not null,subject text not null,
 body text not null,context text not null,status text not null,created_at timestamptz not null default now(),
 accepted_at timestamptz,provider_id text,in_reply_to uuid references public.portfolio_crm_inbound(id) on delete set null
);
create table public.portfolio_crm_files(
 id uuid primary key,user_id uuid not null,name text not null,mime text not null,size bigint not null,sha text not null,
 reusable boolean not null default false,scan_status text not null default 'pending',scan_sha text,
 library_kind text,library_title text,library_archived boolean not null default false,library_expires_at timestamptz
);
create table public.portfolio_crm_inbound_attachments(
 inbound_id uuid not null references public.portfolio_crm_inbound(id) on delete cascade,
 file_id uuid not null references public.portfolio_crm_files(id) on delete cascade,
 primary key(inbound_id,file_id)
);
alter table public.portfolio_crm_inbound enable row level security;
alter table public.portfolio_crm_mail enable row level security;
alter table public.portfolio_crm_files enable row level security;
alter table public.portfolio_crm_inbound_attachments enable row level security;
grant select on public.portfolio_cv_admins to authenticated;
grant select on public.portfolio_crm_inbound,public.portfolio_crm_mail,public.portfolio_crm_files,public.portfolio_crm_inbound_attachments to authenticated;
grant update(read_at) on public.portfolio_crm_inbound to authenticated;
create policy "Approved admins read inbound mail" on public.portfolio_crm_inbound for select to authenticated using(exists(select 1 from public.portfolio_cv_admins a where a.user_id=auth.uid() and lower(a.approved_email)=lower(auth.jwt()->>'email')));
create policy "Approved admins mark inbound read" on public.portfolio_crm_inbound for update to authenticated using(exists(select 1 from public.portfolio_cv_admins a where a.user_id=auth.uid() and lower(a.approved_email)=lower(auth.jwt()->>'email'))) with check(exists(select 1 from public.portfolio_cv_admins a where a.user_id=auth.uid() and lower(a.approved_email)=lower(auth.jwt()->>'email')));
create policy "Approved admins read CRM mail" on public.portfolio_crm_mail for select to authenticated using(exists(select 1 from public.portfolio_cv_admins a where a.user_id=auth.uid() and lower(a.approved_email)=lower(auth.jwt()->>'email')));
create policy "Owner approved admin reads file metadata" on public.portfolio_crm_files for select to authenticated using(user_id=auth.uid() and exists(select 1 from public.portfolio_cv_admins a where a.user_id=auth.uid() and lower(a.approved_email)=lower(auth.jwt()->>'email')));
create policy "Read inbound attachment only with message and file access" on public.portfolio_crm_inbound_attachments for select to authenticated using(exists(select 1 from public.portfolio_crm_inbound m where m.id=inbound_id) and exists(select 1 from public.portfolio_crm_files f where f.id=file_id));
