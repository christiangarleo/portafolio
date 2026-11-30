-- REVIEW ONLY. Do not apply until budget, provider policy and production gate pass.
create table public.cga_mail_gmail_handoffs (
 inbound_id uuid primary key references public.portfolio_crm_inbound(id) on delete restrict,
 provider_email_id uuid not null unique,
 day date not null,
 slot smallint not null check (slot between 1 and 5),
 status text not null default 'claimed' check (status in ('claimed','accepted','send_uncertain')),
 created_at timestamptz not null default now(),
 unique(day,slot)
);
alter table public.cga_mail_gmail_handoffs enable row level security;
revoke all on table public.cga_mail_gmail_handoffs from public,anon,authenticated,service_role;
grant select,insert,update on table public.cga_mail_gmail_handoffs to service_role;
grant select (inbound_id,status) on table public.cga_mail_gmail_handoffs to authenticated;
create policy "Approved admin sees handoff status" on public.cga_mail_gmail_handoffs for select to authenticated using (
 exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email')))
);
