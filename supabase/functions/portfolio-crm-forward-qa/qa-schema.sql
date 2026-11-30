create table public.cga_mail_forward_qa_claims (pilot text primary key check (pilot = 'MAIL-04.7'), provider_email_id uuid not null unique, claimed_at timestamptz not null default now(), outcome text not null default 'claimed' check (outcome in ('claimed','accepted','send_uncertain')));
alter table public.cga_mail_forward_qa_claims enable row level security;
revoke all on table public.cga_mail_forward_qa_claims from public, anon, authenticated, service_role;
grant select, insert, update on table public.cga_mail_forward_qa_claims to service_role;
