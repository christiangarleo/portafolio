-- REVIEW ONLY. Do not apply until budget, provider policy and production gate pass.
create table public.cga_mail_gmail_handoffs (
 inbound_id uuid primary key references public.portfolio_crm_inbound(id) on delete restrict,
 provider_email_id uuid not null unique,
 day date,
 slot smallint check (slot between 1 and 5),
 status text not null default 'claimed' check (status in ('claimed','accepted','send_uncertain','excluded','blocked_limits','blocked_route','blocked_metadata','blocked_content','blocked_known_infected','quota_deferred','failed_preflight')),
 created_at timestamptz not null default now(),
 check ((status in ('claimed','accepted','send_uncertain') and day is not null and slot is not null) or (status not in ('claimed','accepted','send_uncertain') and day is null and slot is null)),
 unique(day,slot)
);
alter table public.cga_mail_gmail_handoffs enable row level security;
revoke all on table public.cga_mail_gmail_handoffs from public,anon,authenticated,service_role;
grant select,insert,update on table public.cga_mail_gmail_handoffs to service_role;
grant select (inbound_id,status) on table public.cga_mail_gmail_handoffs to authenticated;
create policy "Approved admin sees handoff status" on public.cga_mail_gmail_handoffs for select to authenticated using (
 exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email')))
);

-- Same lock as CRM reservation. Five attempts per rolling 24h AND UTC day.
-- Combined internal reservations <=95 in rolling 24h; external provider traffic is not measured.
create function public.reserve_cga_mail_gmail_handoff(p_ref uuid,p_provider uuid)
returns text language plpgsql security invoker set search_path to 'pg_catalog'
as $reserve$
declare v_now timestamptz; v_day date; v_slot integer; v_count integer;
begin
 if current_user<>'service_role' then raise exception 'forbidden'; end if;
 perform pg_advisory_xact_lock(120039871,20261127);
 v_now:=clock_timestamp(); v_day:=(v_now at time zone 'UTC')::date;
 if exists(select 1 from public.cga_mail_gmail_handoffs where inbound_id=p_ref or provider_email_id=p_provider) then return 'already_claimed';end if;
 if not exists(select 1 from public.portfolio_crm_inbound where id=p_ref and provider_email_id=p_provider and attachment_count>0) then return 'blocked_route';end if;
 select count(*) into v_count from public.cga_mail_gmail_handoffs where slot is not null and created_at>v_now-interval '24 hours';
 if v_count>=5 or v_count+(select count(*) from public.portfolio_crm_mail where created_at>v_now-interval '24 hours')>=95 then return 'quota_deferred';end if;
 for v_slot in 1..5 loop
  insert into public.cga_mail_gmail_handoffs(inbound_id,provider_email_id,day,slot,created_at)
  values(p_ref,p_provider,v_day,v_slot,v_now) on conflict do nothing;
  if found then return 'claimed';end if;
  if exists(select 1 from public.cga_mail_gmail_handoffs where inbound_id=p_ref or provider_email_id=p_provider) then return 'already_claimed';end if;
 end loop;
 return 'quota_deferred';
end
$reserve$;
revoke all on function public.reserve_cga_mail_gmail_handoff(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.reserve_cga_mail_gmail_handoff(uuid,uuid) to service_role;
