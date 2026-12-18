-- Private review hardening; no CRM or mail changes.
begin;
revoke truncate,references,trigger on public.portfolio_verified_notices from public,anon,authenticated,service_role;
alter table portfolio_notice_private.review_log add column source_lead_id uuid, add column reviewer_role text not null default current_user;
alter table portfolio_notice_private.review_log add constraint review_evidence_unique unique(evidence_ref);
-- Existing historical reviews may have no source link. New approvals must supply one.
create or replace function portfolio_notice_private.approve_notice(p_notice_id uuid,p_source_lead_id uuid,p_evidence_ref text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 perform 1 from public.portfolio_cv_leads l join public.portfolio_verified_notices n on n.id=p_notice_id
 where l.id=p_source_lead_id and n.occurred_at=date_trunc('hour',l.created_at)
 and ((n.type='cv_requested' and l.kind='solicitud_cv') or (n.type='contact_requested' and l.kind in ('in_house','proyecto') and l.contact_preference='contactame'))
 and n.id=encode(substring(sha256(convert_to((case when n.type='cv_requested' then 'cga-verified-cv-request-v1:' else 'cga-verified-contact-request-v1:' end)||l.id::text,'UTF8')) from 1 for 16),'hex')::uuid;
 if not found then return false; end if;
 perform 1 from public.portfolio_verified_notices where id=p_notice_id and not verified
 and occurred_at between now()-interval '24 hours' and now()
 and type in ('cv_requested','contact_requested') for update;
 if not found then return false; end if;
 insert into portfolio_notice_private.review_log(notice_id,evidence_ref,source_lead_id,reviewer_role)
 values(p_notice_id,p_evidence_ref,p_source_lead_id,current_user) on conflict do nothing;
 if not found then return false; end if;
 update public.portfolio_verified_notices set verified=true where id=p_notice_id;
 return true;
end;
$$;
revoke all on function portfolio_notice_private.approve_notice(uuid,uuid,text) from public,anon,authenticated,service_role;
comment on column portfolio_notice_private.review_log.evidence_ref is 'Unique opaque reference to independently checked private evidence; operator must verify existence and authenticity. Database role is not individual reviewer identity.';
commit;
