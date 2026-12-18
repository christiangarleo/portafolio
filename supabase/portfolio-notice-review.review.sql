-- Operator-only review. Execute as database owner; never expose via REST.
begin;
create schema portfolio_notice_private;
revoke all on schema portfolio_notice_private from public, anon, authenticated, service_role;
create table portfolio_notice_private.review_log (
 notice_id uuid primary key,
 evidence_ref text not null check (evidence_ref ~ '^[A-Za-z0-9_-]{16,100}$'),
 reviewed_at timestamptz not null default now()
);
alter table portfolio_notice_private.review_log enable row level security;
revoke all on portfolio_notice_private.review_log from public, anon, authenticated, service_role;
revoke insert,update,delete on public.portfolio_verified_notices from service_role;
grant insert(id,type,occurred_at) on public.portfolio_verified_notices to service_role;
-- Existing ingestion sends verified=false explicitly: allow that column but enforce false.
grant insert(verified) on public.portfolio_verified_notices to service_role;
create function portfolio_notice_private.guard_notice() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if new.verified then
   if TG_OP='INSERT' then raise exception 'verified insert forbidden'; end if;
   if not exists(select 1 from portfolio_notice_private.review_log where notice_id=new.id) then
     raise exception 'review required';
   end if;
 end if;
 return new;
end;
$$;
revoke all on function portfolio_notice_private.guard_notice() from public,anon,authenticated,service_role;
create trigger guard_verified_notice before insert or update on public.portfolio_verified_notices
for each row execute function portfolio_notice_private.guard_notice();
create function portfolio_notice_private.approve_notice(p_notice_id uuid,p_source_lead_id uuid,p_evidence_ref text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 -- Recompute the opaque projection from the actual private source; no source ID is published.
 perform 1 from public.portfolio_cv_leads l join public.portfolio_verified_notices n on n.id=p_notice_id
 where l.id=p_source_lead_id and n.occurred_at=date_trunc('hour',l.created_at)
 and ((n.type='cv_requested' and l.kind='solicitud_cv') or (n.type='contact_requested' and l.kind in ('in_house','proyecto') and l.contact_preference='contactame'))
 and n.id=encode(substring(sha256(convert_to((case when n.type='cv_requested' then 'cga-verified-cv-request-v1:' else 'cga-verified-contact-request-v1:' end)||l.id::text,'UTF8')) from 1 for 16),'hex')::uuid;
 if not found then return false; end if;
 perform 1 from public.portfolio_verified_notices where id=p_notice_id and not verified
 and occurred_at between now()-interval '24 hours' and now()
 and type in ('cv_requested','contact_requested') for update;
 if not found then return false; end if;
 insert into portfolio_notice_private.review_log(notice_id,evidence_ref) values(p_notice_id,p_evidence_ref);
 update public.portfolio_verified_notices set verified=true where id=p_notice_id;
 return true;
end;
$$;
revoke all on function portfolio_notice_private.approve_notice(uuid,uuid,text) from public,anon,authenticated,service_role;
-- Retention: candidates and published projections 24h; opaque review audit 30d.
-- Hourly maintenance; physical deletion may lag the 24h/30d cutoff by up to one hour.
create function portfolio_notice_private.purge_expired() returns void
language plpgsql security invoker set search_path='' as $$
begin
 delete from public.portfolio_verified_notices where occurred_at < now()-interval '24 hours';
 delete from portfolio_notice_private.review_log where reviewed_at < now()-interval '30 days';
end;
$$;
revoke all on function portfolio_notice_private.purge_expired() from public,anon,authenticated,service_role;
select cron.schedule('portfolio-notice-retention-hourly','17 * * * *','select portfolio_notice_private.purge_expired();');
commit;
