-- Additive, owner-only identity preferences. No changes to send permission, storage or mail history.
begin;
create table public.cga_mail_profiles (
 user_id uuid primary key references auth.users(id) on delete cascade,
 revision uuid not null,
 name_hola text not null,
 name_correo text not null,
 default_sender text not null check(default_sender in ('hola@christianarleo.com','correo@christianarleo.com')),
 photo text,
 constraint cga_mail_profile_names check (
  char_length(name_hola) between 1 and 80 and name_hola=btrim(name_hola) and name_hola !~ '[[:cntrl:]<>@,;:"\\()]'
  and char_length(name_correo) between 1 and 80 and name_correo=btrim(name_correo) and name_correo !~ '[[:cntrl:]<>@,;:"\\()]'
 ),
 constraint cga_mail_profile_photo check (
  photo is null or (octet_length(photo)<=150000 and photo ~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]*={0,2}$')
 )
);
alter table public.cga_mail_profiles enable row level security;
revoke all on public.cga_mail_profiles from public,anon,authenticated;
grant select,insert,update on public.cga_mail_profiles to authenticated;
grant select on public.cga_mail_profiles to service_role;
create policy "Approved owner profile" on public.cga_mail_profiles
 for all to authenticated
 using (user_id=(select auth.uid()) and exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email'))))
 with check (user_id=(select auth.uid()) and exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email'))));
commit;
