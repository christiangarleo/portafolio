-- Candidate only: activation is separate. No existing rows or permissions modified.
begin;
create schema cga_mail_schedule_private;
revoke all on schema cga_mail_schedule_private from public,anon,authenticated;
grant usage on schema cga_mail_schedule_private to service_role;
create table public.portfolio_crm_scheduled_mail(
 id uuid primary key, actor_id uuid not null, payload jsonb not null,
 scheduled_at timestamptz not null, created_at timestamptz not null default clock_timestamp(),
 status text not null default 'scheduled' check(status in ('scheduled','dispatching','accepted','failed','uncertain','cancelled')),
 claimed_at timestamptz, finished_at timestamptz, detail text,
 check(jsonb_typeof(payload)='object' and octet_length(payload::text)<=24000 and payload->>'id'=id::text and payload->>'context'='general')
);
alter table public.portfolio_crm_scheduled_mail enable row level security;
revoke all on public.portfolio_crm_scheduled_mail from public,anon,authenticated;
grant select,insert,update on public.portfolio_crm_scheduled_mail to service_role;
create index cga_mail_schedule_due on public.portfolio_crm_scheduled_mail(scheduled_at,id) where status='scheduled';
create index cga_mail_schedule_actor on public.portfolio_crm_scheduled_mail(actor_id,scheduled_at);
create table public.portfolio_crm_schedule_control(id boolean primary key default true check(id),enabled boolean not null default false);
insert into public.portfolio_crm_schedule_control values(true,false);
alter table public.portfolio_crm_schedule_control enable row level security;
revoke all on public.portfolio_crm_schedule_control from public,anon,authenticated;
grant select on public.portfolio_crm_schedule_control to service_role;
create table cga_mail_schedule_private.nonce(digest text primary key,expires_at timestamptz not null);
alter table cga_mail_schedule_private.nonce enable row level security;
revoke all on cga_mail_schedule_private.nonce from public,anon,authenticated;
grant select,delete on cga_mail_schedule_private.nonce to service_role;
create function public.cga_enqueue_scheduled_mail(p_id uuid,p_actor uuid,p_payload jsonb,p_when timestamptz) returns jsonb language plpgsql security invoker set search_path='' as $$
declare prior public.portfolio_crm_scheduled_mail%rowtype;
begin
 if current_user<>'service_role' then raise exception 'forbidden';end if;
 if not exists(select 1 from public.portfolio_cv_admins where user_id=p_actor) then return jsonb_build_object('status','forbidden');end if;
 perform pg_advisory_xact_lock(120039871,20261206);
 select * into prior from public.portfolio_crm_scheduled_mail where id=p_id;
 if found then
  if prior.actor_id is distinct from p_actor or prior.payload is distinct from p_payload or prior.scheduled_at is distinct from p_when then return jsonb_build_object('status','conflict');end if;
  return jsonb_build_object('status',prior.status,'existing',true);
 end if;
 if not exists(select 1 from public.portfolio_crm_schedule_control where enabled) then return jsonb_build_object('status','schedule_disabled');end if;
 if p_when is null or p_when<clock_timestamp()+interval '1 minute' or p_when>clock_timestamp()+interval '30 days' then return jsonb_build_object('status','invalid_date');end if;
 if exists(select 1 from public.portfolio_crm_mail where id=p_id) then return jsonb_build_object('status','conflict');end if;
 if (select count(*) from public.portfolio_crm_scheduled_mail where actor_id=p_actor and status in ('scheduled','dispatching'))>=50 then return jsonb_build_object('status','limit');end if;
 insert into public.portfolio_crm_scheduled_mail(id,actor_id,payload,scheduled_at) values(p_id,p_actor,p_payload,p_when);
 return jsonb_build_object('status','scheduled');
end$$;
revoke all on function public.cga_enqueue_scheduled_mail(uuid,uuid,jsonb,timestamptz) from public,anon,authenticated;
grant execute on function public.cga_enqueue_scheduled_mail(uuid,uuid,jsonb,timestamptz) to service_role;
create function public.cga_claim_scheduled_mail(p_nonce text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare job public.portfolio_crm_scheduled_mail%rowtype; consumed text;
begin
 if current_user<>'service_role' or p_nonce is null or p_nonce !~ '^[a-f0-9]{64}$' then return null;end if;
 delete from cga_mail_schedule_private.nonce where digest=encode(sha256(convert_to(p_nonce,'UTF8')),'hex') and expires_at>clock_timestamp() returning digest into consumed;
 if consumed is null or not exists(select 1 from public.portfolio_crm_schedule_control where enabled) then return null;end if;
 select * into job from public.portfolio_crm_scheduled_mail where status='scheduled' and scheduled_at<=clock_timestamp() order by scheduled_at,id for update skip locked limit 1;
 if not found then return null;end if;
 update public.portfolio_crm_scheduled_mail set status='dispatching',claimed_at=clock_timestamp() where id=job.id;
 return jsonb_build_object('id',job.id,'actor_id',job.actor_id,'payload',job.payload);
end$$;
revoke all on function public.cga_claim_scheduled_mail(text) from public,anon,authenticated;
grant execute on function public.cga_claim_scheduled_mail(text) to service_role;
create function cga_mail_schedule_private.dispatch() returns void language plpgsql security invoker set search_path='' as $$
declare token text;
begin
 if current_user<>'postgres' then raise exception 'forbidden';end if;
 -- Do not automatically retry a claimed job, even after a crash.
 update public.portfolio_crm_scheduled_mail q set status=case when m.status in ('accepted','failed') then m.status else 'uncertain' end,finished_at=clock_timestamp(),detail='reconciled'
 from public.portfolio_crm_mail m where q.id=m.id and q.status='dispatching' and q.claimed_at<clock_timestamp()-interval '10 minutes';
 update public.portfolio_crm_scheduled_mail set status='uncertain',finished_at=clock_timestamp(),detail='unconfirmed' where status='dispatching' and claimed_at<clock_timestamp()-interval '10 minutes';
 delete from cga_mail_schedule_private.nonce where expires_at<=clock_timestamp();
 if not exists(select 1 from public.portfolio_crm_schedule_control where enabled) or not exists(select 1 from public.portfolio_crm_scheduled_mail where status='scheduled' and scheduled_at<=clock_timestamp()) then return;end if;
 token:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
 insert into cga_mail_schedule_private.nonce values(encode(sha256(convert_to(token,'UTF8')),'hex'),clock_timestamp()+interval '2 minutes');
 perform net.http_post(url:='https://gprhevdotoykofrxbufv.supabase.co/functions/v1/portfolio-crm-scheduled',headers:=jsonb_build_object('Content-Type','application/json','X-CGA-Schedule-Nonce',token),body:='{}'::jsonb,timeout_milliseconds:=120000);
end$$;
revoke all on function cga_mail_schedule_private.dispatch() from public,anon,authenticated,service_role;
commit;
