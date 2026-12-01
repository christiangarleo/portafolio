-- Isolated synthetic browser QA. One lifetime reservation per admin. Reuse existing QA bucket.
create table public.cga_mail_share_browser_qa (
 id uuid primary key,
 owner_id uuid not null references auth.users(id) on delete restrict,
 slot smallint not null default 1 check (slot=1),
 filename text not null check (filename='CGA-MAIL-05.3-QA.pdf'),
 size integer not null check (size=603),
 sha text not null check (sha='911f89ed76c92f76995e49ba31b5649d52483a01f97ccaf022bd9a8e6bd9c628'),
 token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
 redemptions smallint not null default 0 check (redemptions between 0 and 10),
 status text not null default 'pending' check (status in ('pending','ready','revoked')),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null,
 check (slot is not null or status='revoked'),
 check (expires_at>created_at and expires_at<=created_at+interval '16 minutes'),
 unique(owner_id,slot)
);
alter table public.cga_mail_share_browser_qa enable row level security;
revoke all on table public.cga_mail_share_browser_qa from public,anon,authenticated,service_role;
grant select,insert,update on table public.cga_mail_share_browser_qa to service_role;

create policy "CGA browser QA bucket service only" on storage.objects as restrictive for all to anon, authenticated using (bucket_id <> 'cga-mail-share-qa') with check (bucket_id <> 'cga-mail-share-qa');
