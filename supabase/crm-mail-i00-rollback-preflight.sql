-- REVIEW ONLY. Read-only aggregate gate after I00 schema is installed.
-- A zero blocker count is necessary, never sufficient for rollback authorization.
-- Do not DROP the additive schema or downgrade while incompatible data exists.
with blockers as (
 select 'draft_version_or_classification' as reason,count(*)::bigint as affected
 from public.portfolio_crm_drafts
 where payload->'v' is distinct from '1'::jsonb
    or payload ? 'recipient_fields'
    or (payload ? 'categories' and payload->'categories' is distinct from '["general"]'::jsonb)
 union all
 select 'active_or_uncertain_schedule',count(*)
 from public.portfolio_crm_scheduled_mail where status in ('scheduled','dispatching','uncertain')
 union all
 select 'pending_or_uncertain_reservation',count(*)
 from public.portfolio_crm_mail where status in ('pending','uncertain')
 union all
 select 'multi_recipient_history',count(*)
 from public.portfolio_crm_mail_reservation_recipients
 union all
 select 'inbound_mailbox_state',count(*)
 from public.portfolio_crm_inbound_state where archived_at is not null or deleted_at is not null or starred_at is not null
 union all
 select 'outbound_mailbox_state',count(*)
 from public.portfolio_crm_outbound_state where archived_at is not null or deleted_at is not null or starred_at is not null or purged_at is not null
 union all
 select 'classification_history',(select count(*) from public.portfolio_crm_inbound_category_links)+(select count(*) from public.portfolio_crm_outbound_category_links)+(select count(*) from public.portfolio_crm_mail_reservation_categories)
 union all
 select 'private_file_preferences',count(*) from public.portfolio_crm_file_preferences
 union all
 select 'personal_mail_tags',(select count(*) from public.portfolio_crm_inbound_personal_tags)+(select count(*) from public.portfolio_crm_outbound_personal_tags)
 union all
 select 'mailbox_preferences',count(*) from public.portfolio_crm_mailbox_preferences where page_size<>30 or grouped or shortcuts_enabled
 union all
 select 'retired_message_tombstones',count(*) from public.portfolio_crm_mail_purge_audit
 union all
 select 'recipient_suppressions',count(*) from public.portfolio_crm_recipient_suppressions
 union all
 select 'recipient_hold_history',count(*) from cga_mail_private.recipient_hold_events
 union all
 select 'scheduler_not_paused',case when count(*)=1 and bool_and(enabled is false) then 0::bigint else 1::bigint end from public.portfolio_crm_schedule_control
)
select coalesce(sum(affected),0)=0 as no_catalog_blockers,
 jsonb_object_agg(reason,affected order by reason) as blocker_counts
from blockers;
