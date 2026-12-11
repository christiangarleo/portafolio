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
create table public.portfolio_cv_leads(id uuid primary key,email text,contact_preference text default 'contactar',contact_override_at timestamptz,decision_status text,email_sent_at timestamptz,status text);
create table public.portfolio_crm_inbound(
 id uuid primary key,provider_email_id uuid not null unique,sender text not null,recipients text[] not null default '{}',
 subject text not null,body text not null,body_limited boolean not null default false,attachment_count integer not null default 0,lead_id uuid,outbound_id uuid,received_at timestamptz not null default now(),read_at timestamptz
);
create table public.portfolio_crm_mail(
 id uuid primary key,actor_id uuid not null,lead_id uuid,recipient text not null,sender text not null,subject text not null,
 body text not null,context text not null,status text not null,created_at timestamptz not null default now(),
 accepted_at timestamptz,provider_id text,reply_address text unique,in_reply_to uuid references public.portfolio_crm_inbound(id) on delete set null
);
alter table public.portfolio_crm_inbound add foreign key(outbound_id) references public.portfolio_crm_mail(id) on delete set null;
create table public.portfolio_crm_files(
 id uuid primary key,user_id uuid not null,name text not null,mime text not null,size integer not null,sha text not null,
 reusable boolean not null default false,scan_status text not null default 'pending',scan_sha text,
 library_kind text,library_title text,library_archived boolean not null default false,library_expires_at timestamptz
);
create table public.portfolio_crm_drafts(user_id uuid primary key,payload jsonb not null,
 constraint portfolio_crm_drafts_payload_check check(jsonb_typeof(payload)='object' and payload->'v'='1'::jsonb));
create table public.portfolio_crm_scheduled_mail(
 id uuid primary key,actor_id uuid not null,payload jsonb not null,
 scheduled_at timestamptz not null,created_at timestamptz not null default clock_timestamp(),
 status text not null default 'scheduled' check(status in ('scheduled','dispatching','accepted','failed','uncertain','cancelled')),
 claimed_at timestamptz,finished_at timestamptz,detail text,
 check(jsonb_typeof(payload)='object' and octet_length(payload::text)<=24000 and payload->>'id'=id::text and payload->>'context'='general')
);
alter table public.portfolio_crm_scheduled_mail enable row level security;
revoke all on public.portfolio_crm_scheduled_mail from public,anon,authenticated;
grant select,insert,update on public.portfolio_crm_scheduled_mail to service_role;
create table public.portfolio_crm_inbound_attachments(
 inbound_id uuid not null references public.portfolio_crm_inbound(id) on delete cascade,
 file_id uuid not null references public.portfolio_crm_files(id) on delete cascade,
 primary key(inbound_id,file_id)
);
grant all on public.portfolio_cv_admins,public.portfolio_cv_leads,public.portfolio_crm_inbound,public.portfolio_crm_mail,public.portfolio_crm_files,public.portfolio_crm_inbound_attachments to service_role;
create function public.reserve_portfolio_crm_general_mail(p_id uuid,p_actor uuid,p_recipient text,p_subject text,p_body text,p_reply uuid,p_sender text) returns jsonb language plpgsql security invoker set search_path='pg_catalog' as $$
declare prior public.portfolio_crm_mail%rowtype;
begin
 if current_user<>'service_role' then raise exception 'forbidden';end if;
 if not exists(select 1 from public.portfolio_cv_admins where user_id=p_actor) then return jsonb_build_object('status','forbidden');end if;
 select * into prior from public.portfolio_crm_mail where id=p_id;
 if found then
  if prior.actor_id is distinct from p_actor or prior.sender is distinct from p_sender or prior.recipient is distinct from p_recipient or prior.subject is distinct from p_subject or prior.body is distinct from p_body or prior.in_reply_to is distinct from p_reply then return jsonb_build_object('status','conflict');end if;
  return jsonb_build_object('status',prior.status,'existing',true);
 end if;
 insert into public.portfolio_crm_mail(id,actor_id,recipient,sender,subject,body,context,status,in_reply_to)
 values(p_id,p_actor,p_recipient,p_sender,p_subject,p_body,'general','pending',p_reply);
 return jsonb_build_object('status','reserved','recipient',p_recipient,'sender',p_sender);
end$$;
create function public.reserve_portfolio_crm_mail(p_id uuid,p_lead uuid,p_actor uuid,p_subject text,p_body text,p_context text,p_sender text,p_reply uuid) returns jsonb language plpgsql security invoker set search_path='pg_catalog' as $$
declare prior public.portfolio_crm_mail%rowtype;target public.portfolio_cv_leads%rowtype;
begin
 if current_user<>'service_role' then raise exception 'forbidden';end if;
 if not exists(select 1 from public.portfolio_cv_admins where user_id=p_actor) then return jsonb_build_object('status','forbidden');end if;
 select * into prior from public.portfolio_crm_mail where id=p_id;
 if found then
  if prior.actor_id is distinct from p_actor or prior.lead_id is distinct from p_lead or prior.sender is distinct from p_sender or prior.subject is distinct from p_subject or prior.body is distinct from p_body or prior.context is distinct from p_context or prior.in_reply_to is distinct from p_reply then return jsonb_build_object('status','conflict');end if;
  return jsonb_build_object('status',prior.status,'existing',true);
 end if;
 select * into target from public.portfolio_cv_leads where id=p_lead;
 if not found then return jsonb_build_object('status','unavailable');end if;
 insert into public.portfolio_crm_mail(id,actor_id,lead_id,recipient,sender,subject,body,context,status,in_reply_to)
 values(p_id,p_actor,p_lead,target.email,p_sender,p_subject,p_body,p_context,'pending',p_reply);
 return jsonb_build_object('status','reserved','recipient',target.email,'sender',p_sender);
end$$;
revoke all on function public.reserve_portfolio_crm_general_mail(uuid,uuid,text,text,text,uuid,text) from public,anon,authenticated;
revoke all on function public.reserve_portfolio_crm_mail(uuid,uuid,uuid,text,text,text,text,uuid) from public,anon,authenticated;
grant execute on function public.reserve_portfolio_crm_general_mail(uuid,uuid,text,text,text,uuid,text) to service_role;
grant execute on function public.reserve_portfolio_crm_mail(uuid,uuid,uuid,text,text,text,text,uuid) to service_role;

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
