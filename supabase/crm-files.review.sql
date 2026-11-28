-- REVIEW ONLY: private immutable files and reusable image catalog.
begin;
create table public.portfolio_crm_files (
 id uuid primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 name text not null check(char_length(name) between 1 and 120),
 mime text not null check(mime in ('application/pdf','image/png','image/jpeg','image/webp','image/gif','text/plain','application/zip','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.openxmlformats-officedocument.presentationml.presentation')),
 size integer not null check(size between 1 and 5242880),
 sha text not null check(sha ~ '^[a-f0-9]{64}$'),
 reusable boolean not null default false check(not reusable or mime in ('image/png','image/jpeg','image/webp','image/gif')),
 created_at timestamptz not null default now()
);
alter table public.portfolio_crm_files enable row level security;
revoke all on public.portfolio_crm_files from public,anon,authenticated;
grant select,insert on public.portfolio_crm_files to authenticated;
grant select on public.portfolio_crm_files to service_role;
create index portfolio_crm_files_owner_created on public.portfolio_crm_files(user_id,created_at desc);
create policy "Owner approved admin reads file metadata" on public.portfolio_crm_files for select to authenticated
 using(user_id=(select auth.uid()) and exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email'))));
create policy "Owner approved admin inserts file metadata" on public.portfolio_crm_files for insert to authenticated
 with check(user_id=(select auth.uid()) and exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email'))));
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('cga-mail-files','cga-mail-files',false,5242880,array['application/pdf','image/png','image/jpeg','image/webp','image/gif','text/plain','application/zip','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.openxmlformats-officedocument.presentationml.presentation']);
-- Upload requires a pre-existing own metadata row and exact opaque path; no overwrite/delete grants.
create policy "CGA mail files owner reads" on storage.objects for select to authenticated
 using(bucket_id='cga-mail-files' and exists(select 1 from public.portfolio_crm_files f where f.user_id=(select auth.uid()) and storage.objects.name=f.user_id::text||'/'||f.id::text));
create policy "CGA mail files owner inserts once" on storage.objects for insert to authenticated
 with check(bucket_id='cga-mail-files' and exists(select 1 from public.portfolio_crm_files f where f.user_id=(select auth.uid()) and storage.objects.name=f.user_id::text||'/'||f.id::text));
-- Restrictive ceilings protect this bucket even if other permissive policies exist.
create policy "CGA mail files read ceiling" on storage.objects as restrictive for select to authenticated
 using(bucket_id<>'cga-mail-files' or exists(select 1 from public.portfolio_crm_files f where f.user_id=(select auth.uid()) and storage.objects.name=f.user_id::text||'/'||f.id::text));
create policy "CGA mail files insert ceiling" on storage.objects as restrictive for insert to authenticated
 with check(bucket_id<>'cga-mail-files' or exists(select 1 from public.portfolio_crm_files f where f.user_id=(select auth.uid()) and storage.objects.name=f.user_id::text||'/'||f.id::text));
create policy "CGA mail files immutable update" on storage.objects as restrictive for update to authenticated
 using(bucket_id<>'cga-mail-files') with check(bucket_id<>'cga-mail-files');
create policy "CGA mail files immutable delete" on storage.objects as restrictive for delete to authenticated using(bucket_id<>'cga-mail-files');
create policy "CGA mail files deny anonymous" on storage.objects as restrictive for all to anon
 using(bucket_id<>'cga-mail-files') with check(bucket_id<>'cga-mail-files');
commit;
