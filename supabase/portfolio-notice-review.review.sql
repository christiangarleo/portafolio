-- Trusted operator review only; no public RPC and no automatic promotion.
-- Run in a privileged SQL session after independently confirming a genuine request.
-- Evidence reference must be an opaque internal audit reference, never visitor PII.
begin;
create schema if not exists portfolio_notice_private;
revoke all on schema portfolio_notice_private from public, anon, authenticated;
create table portfolio_notice_private.review_log (
 notice_id uuid primary key references public.portfolio_verified_notices(id),
 evidence_ref text not null check (evidence_ref ~ '^[A-Za-z0-9_-]{16,100}$'),
 reviewed_at timestamptz not null default now()
);
alter table portfolio_notice_private.review_log enable row level security;
revoke all on portfolio_notice_private.review_log from public, anon, authenticated;
grant usage on schema portfolio_notice_private to service_role;
grant select,insert on portfolio_notice_private.review_log to service_role;
create function portfolio_notice_private.approve_notice(p_notice_id uuid,p_evidence_ref text)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
 update public.portfolio_verified_notices
 set verified=true
 where id=p_notice_id and not verified
 and occurred_at between now()-interval '24 hours' and now()
 and type in ('cv_requested','contact_requested');
 if not found then return false; end if;
 insert into portfolio_notice_private.review_log(notice_id,evidence_ref)
 values(p_notice_id,p_evidence_ref);
 return true;
end;
$$;
revoke all on function portfolio_notice_private.approve_notice(uuid,text) from public,anon,authenticated;
grant execute on function portfolio_notice_private.approve_notice(uuid,text) to service_role;
commit;
