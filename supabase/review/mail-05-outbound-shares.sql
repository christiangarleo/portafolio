-- REVIEW ONLY. Separate, private copies of owner-created outbound PDFs; no inbound file access.
create table public.cga_mail_outbound_shares (
 id uuid primary key,
 owner_id uuid not null references auth.users(id) on delete restrict,
 slot smallint check (slot between 1 and 5),
 filename text not null check (length(filename) between 5 and 120),
 size integer not null check (size between 1 and 5242880),
 sha text not null check (sha ~ '^[a-f0-9]{64}$'),
 token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
 redemptions smallint not null default 0 check (redemptions between 0 and 10),
 status text not null default 'pending' check (status in ('pending','ready','revoked')),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null,
 check (slot is not null or status='revoked'),
 check (expires_at>created_at and expires_at<=created_at+interval '7 days 1 minute'),
 unique(owner_id,slot)
);
alter table public.cga_mail_outbound_shares enable row level security;
revoke all on table public.cga_mail_outbound_shares from public,anon,authenticated,service_role;
grant select,insert,update on table public.cga_mail_outbound_shares to service_role;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('cga-mail-outbound-share','cga-mail-outbound-share',false,5242880,array['application/pdf']);
-- Explicit restrictive guard also blocks accidental future permissive policies.
create policy "CGA outbound share service only" on storage.objects as restrictive for all to anon, authenticated
using (bucket_id <> 'cga-mail-outbound-share') with check (bucket_id <> 'cga-mail-outbound-share');
