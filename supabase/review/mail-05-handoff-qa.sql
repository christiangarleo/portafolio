-- QA only: fixed synthetic message, one irreversible attempt, no access by browser roles.
create table public.cga_mail_handoff_053_qa (
 inbound_id uuid primary key references public.portfolio_crm_inbound(id) on delete restrict check(inbound_id='1f2eb2f1-d5db-43bf-8d21-27af0f8be080'),
 provider_email_id uuid unique not null check(provider_email_id='eac03e90-c93e-4d2f-be4f-1c92c7dd5e2d'),
 day date not null,
 slot smallint not null check(slot=1),
 status text not null default 'claimed' check(status in ('claimed','accepted','send_uncertain')),
 created_at timestamptz not null default now()
);
alter table public.cga_mail_handoff_053_qa enable row level security;
revoke all on table public.cga_mail_handoff_053_qa from public,anon,authenticated,service_role;
grant select,insert,update on table public.cga_mail_handoff_053_qa to service_role;
