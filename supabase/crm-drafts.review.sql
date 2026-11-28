-- REVIEW ONLY. Deploy separately after isolated RLS/CRUD tests and approval.
begin;
create table public.portfolio_crm_drafts (
 user_id uuid primary key references auth.users(id) on delete cascade,
 revision uuid not null,
 payload jsonb not null,
 updated_at timestamptz not null default now(),
 constraint portfolio_crm_drafts_payload_check check (
  jsonb_typeof(payload)='object' and octet_length(payload::text)<=24000
  and payload ?& array['v','sender','to','subject','source','rich','signature','reply','attempt']
  and payload->'v'='1'::jsonb
  and jsonb_typeof(payload->'sender')='string' and payload->>'sender' in ('','hola@christianarleo.com','correo@christianarleo.com')
  and jsonb_typeof(payload->'to')='string' and char_length(payload->>'to')<=254
  and jsonb_typeof(payload->'subject')='string' and char_length(payload->>'subject')<=180
  and jsonb_typeof(payload->'source')='string' and char_length(payload->>'source')<=5000
  and jsonb_typeof(payload->'rich')='boolean'
  and jsonb_typeof(payload->'signature')='string' and char_length(payload->>'signature')<=64
  and (payload->'reply'='null'::jsonb or (jsonb_typeof(payload->'reply')='string' and payload->>'reply' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'))
  and (payload->'attempt'='null'::jsonb or (jsonb_typeof(payload->'attempt')='string' and payload->>'attempt' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'))
 )
);
alter table public.portfolio_crm_drafts enable row level security;
revoke all on public.portfolio_crm_drafts from public,anon,authenticated;
grant select,insert,update,delete on public.portfolio_crm_drafts to authenticated;
create policy "Owner approved admin draft" on public.portfolio_crm_drafts
 for all to authenticated
 using (user_id=(select auth.uid()) and exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email'))))
 with check (user_id=(select auth.uid()) and exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email'))));
commit;
