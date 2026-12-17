create table public.portfolio_verified_notices (
 id uuid primary key default gen_random_uuid(),
 type text not null check (type in ('cv_requested','cv_downloaded','portfolio_explored','professional_profile_viewed','intro_video_played','contact_requested','linkedin_accessed','portfolio_shared','whatsapp_message_sent')),
 occurred_at timestamptz not null check (occurred_at = date_trunc('hour', occurred_at)),
 verified boolean not null default false
);
alter table public.portfolio_verified_notices enable row level security;
revoke all on public.portfolio_verified_notices from public, anon, authenticated;
grant select on public.portfolio_verified_notices to anon, authenticated;
grant select,insert,update,delete on public.portfolio_verified_notices to service_role;
create policy verified_recent_read on public.portfolio_verified_notices for select to anon,authenticated using (verified and occurred_at <= now()-interval '1 hour' and occurred_at >= now()-interval '24 hours');
comment on table public.portfolio_verified_notices is 'Anonymous publication projection only. Trusted server publisher must independently verify evidence, exclude QA, deduplicate and round time down to hour. No visitor identifiers or raw CRM records.';
