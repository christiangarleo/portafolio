-- REVIEW ONLY: additive CV catalog on the existing immutable mail-file store.
-- No object copies, bucket creation, scan-status bypass, or changes to the legacy portal.
begin;
alter table public.portfolio_crm_files
 add column library_kind text,
 add column library_title text,
 add column library_archived boolean not null default false,
 add constraint portfolio_crm_files_library_shape check (
  (library_kind is null and library_title is null and not library_archived)
  or (library_kind in ('general','personalizado') and library_kind is not null
      and mime='application/pdf' and not reusable
      and library_title is not null and char_length(btrim(library_title)) between 1 and 140
      and library_title=btrim(library_title))
 );
-- Only explicitly uploaded library PDFs participate; existing attachments are untouched.
create unique index portfolio_crm_files_library_owner_sha
 on public.portfolio_crm_files(user_id,sha) where library_kind is not null;
grant insert(library_kind,library_title) on public.portfolio_crm_files to authenticated;
grant select(library_kind,library_title,library_archived) on public.portfolio_crm_files to authenticated,service_role;
grant update(library_title,library_archived) on public.portfolio_crm_files to authenticated;
create policy "Owner approved admin edits CV catalog labels" on public.portfolio_crm_files
 for update to authenticated
 using(library_kind is not null and user_id=(select auth.uid())
 and exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email'))))
 with check(library_kind is not null and user_id=(select auth.uid())
 and exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email'))));
-- Preserve scanner permissions and all existing storage policies.
commit;
