-- REVIEW ONLY: association between inbound message and immutable quarantined file.
-- Single-owner file model; does not broaden access to a shared mailbox.
begin;
create table public.portfolio_crm_inbound_attachments (
 inbound_id uuid not null references public.portfolio_crm_inbound(id) on delete cascade,
 provider_attachment_id text not null check(char_length(provider_attachment_id) between 1 and 200),
 file_id uuid not null unique references public.portfolio_crm_files(id) on delete cascade,
 created_at timestamptz not null default now(),
 primary key(inbound_id,provider_attachment_id)
);
alter table public.portfolio_crm_inbound_attachments enable row level security;
revoke all on public.portfolio_crm_inbound_attachments from public,anon,authenticated,service_role;
grant select on public.portfolio_crm_inbound_attachments to authenticated;
grant select,insert on public.portfolio_crm_inbound_attachments to service_role;
-- Both parent records must be visible under their existing RLS.
create policy "Read inbound attachment only with message and file access"
 on public.portfolio_crm_inbound_attachments for select to authenticated
 using(exists(select 1 from public.portfolio_crm_inbound m where m.id=inbound_id)
 and exists(select 1 from public.portfolio_crm_files f where f.id=file_id));
commit;
