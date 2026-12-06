begin;

-- Private metadata only. Existing message bodies and file objects are not rewritten.
alter table public.portfolio_crm_inbound
 add column if not exists archived_at timestamptz,
 add column if not exists deleted_at timestamptz,
 add column if not exists deleted_by uuid,
 add column if not exists starred_at timestamptz,
 add column if not exists state_updated_at timestamptz not null default clock_timestamp();
alter table public.portfolio_crm_mail
 add column if not exists archived_at timestamptz,
 add column if not exists deleted_at timestamptz,
 add column if not exists deleted_by uuid,
 add column if not exists starred_at timestamptz,
 add column if not exists state_updated_at timestamptz not null default clock_timestamp();

do $$
begin
 if not exists(select 1 from pg_constraint where conrelid='public.portfolio_crm_inbound'::regclass and conname='portfolio_crm_inbound_deleted_by_check') then
  alter table public.portfolio_crm_inbound add constraint portfolio_crm_inbound_deleted_by_check check((deleted_at is null)=(deleted_by is null));
 end if;
 if not exists(select 1 from pg_constraint where conrelid='public.portfolio_crm_mail'::regclass and conname='portfolio_crm_mail_deleted_by_check') then
  alter table public.portfolio_crm_mail add constraint portfolio_crm_mail_deleted_by_check check((deleted_at is null)=(deleted_by is null));
 end if;
end$$;

create index if not exists portfolio_crm_inbound_active_time on public.portfolio_crm_inbound(received_at desc,id desc) where deleted_at is null and archived_at is null;
create index if not exists portfolio_crm_inbound_trash_time on public.portfolio_crm_inbound(deleted_at,id) where deleted_at is not null;
create index if not exists portfolio_crm_inbound_starred_time on public.portfolio_crm_inbound(starred_at desc,id desc) where starred_at is not null and deleted_at is null;
create index if not exists portfolio_crm_mail_active_time on public.portfolio_crm_mail(created_at desc,id desc) where deleted_at is null and archived_at is null;
create index if not exists portfolio_crm_mail_trash_time on public.portfolio_crm_mail(deleted_at,id) where deleted_at is not null;
create index if not exists portfolio_crm_mail_starred_time on public.portfolio_crm_mail(starred_at desc,id desc) where starred_at is not null and deleted_at is null;

-- Keep message content immutable to authenticated clients; only mailbox state is editable.
revoke update,delete on public.portfolio_crm_inbound from public,anon,authenticated;
grant update(read_at,archived_at,deleted_at,deleted_by,starred_at,state_updated_at) on public.portfolio_crm_inbound to authenticated;
revoke update,delete on public.portfolio_crm_mail from public,anon,authenticated;
grant update(archived_at,deleted_at,deleted_by,starred_at,state_updated_at) on public.portfolio_crm_mail to authenticated;

do $$
begin
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='portfolio_crm_mail' and policyname='Approved admins update outbound mailbox state') then
  create policy "Approved admins update outbound mailbox state" on public.portfolio_crm_mail for update to authenticated
  using(exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email'))))
  with check(exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email'))));
 end if;
end$$;

create table if not exists public.portfolio_crm_mail_categories(
 category_id text primary key check(category_id ~ '^[a-z][a-z0-9_-]{0,31}$'),
 name text not null unique,
 sort_order smallint not null unique,
 active boolean not null default true,
 created_at timestamptz not null default clock_timestamp()
);
alter table public.portfolio_crm_mail_categories enable row level security;
revoke all on public.portfolio_crm_mail_categories from public,anon,authenticated;
grant select on public.portfolio_crm_mail_categories to authenticated,service_role;
do $$
begin
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='portfolio_crm_mail_categories' and policyname='Approved admins read mail categories') then
  create policy "Approved admins read mail categories" on public.portfolio_crm_mail_categories for select to authenticated
  using(exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email'))));
 end if;
end$$;
insert into public.portfolio_crm_mail_categories(category_id,name,sort_order) values
 ('clientes','Clientes',10),('prospectos','Prospectos',20),('proyectos','Proyectos',30),
 ('preventa','Preventa',40),('general','General',50),('proveedores','Proveedores',60),
 ('alianzas','Alianzas',70),('administrativo','Administrativo',80),('personal','Personal',90),
 ('publicidad','Publicidad',100),('alertas','Alertas',110)
on conflict(category_id) do nothing;

create table if not exists public.portfolio_crm_inbound_category_links(
 inbound_id uuid not null references public.portfolio_crm_inbound(id) on delete cascade,
 category_id text not null references public.portfolio_crm_mail_categories(category_id) on delete restrict,
 created_by uuid not null default auth.uid(),
 created_at timestamptz not null default clock_timestamp(),
 primary key(inbound_id,category_id)
);
create table if not exists public.portfolio_crm_outbound_category_links(
 outbound_id uuid not null references public.portfolio_crm_mail(id) on delete cascade,
 category_id text not null references public.portfolio_crm_mail_categories(category_id) on delete restrict,
 created_by uuid not null default auth.uid(),
 created_at timestamptz not null default clock_timestamp(),
 primary key(outbound_id,category_id)
);
create index if not exists portfolio_crm_inbound_categories_lookup on public.portfolio_crm_inbound_category_links(category_id,inbound_id);
create index if not exists portfolio_crm_outbound_categories_lookup on public.portfolio_crm_outbound_category_links(category_id,outbound_id);
alter table public.portfolio_crm_inbound_category_links enable row level security;
alter table public.portfolio_crm_outbound_category_links enable row level security;
revoke all on public.portfolio_crm_inbound_category_links,public.portfolio_crm_outbound_category_links from public,anon,authenticated;
grant select,insert,delete on public.portfolio_crm_inbound_category_links,public.portfolio_crm_outbound_category_links to authenticated,service_role;
do $$
begin
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='portfolio_crm_inbound_category_links' and policyname='Approved admins read inbound categories') then
  create policy "Approved admins read inbound categories" on public.portfolio_crm_inbound_category_links for select to authenticated
  using(exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email'))));
 end if;
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='portfolio_crm_inbound_category_links' and policyname='Approved admins classify inbound') then
  create policy "Approved admins classify inbound" on public.portfolio_crm_inbound_category_links for insert to authenticated
  with check(exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email'))));
 end if;
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='portfolio_crm_inbound_category_links' and policyname='Approved admins reclassify inbound') then
  create policy "Approved admins reclassify inbound" on public.portfolio_crm_inbound_category_links for delete to authenticated
  using(exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email'))));
 end if;
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='portfolio_crm_outbound_category_links' and policyname='Approved admins read outbound categories') then
  create policy "Approved admins read outbound categories" on public.portfolio_crm_outbound_category_links for select to authenticated
  using(exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email'))));
 end if;
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='portfolio_crm_outbound_category_links' and policyname='Approved admins classify outbound') then
  create policy "Approved admins classify outbound" on public.portfolio_crm_outbound_category_links for insert to authenticated
  with check(exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email'))));
 end if;
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='portfolio_crm_outbound_category_links' and policyname='Approved admins reclassify outbound') then
  create policy "Approved admins reclassify outbound" on public.portfolio_crm_outbound_category_links for delete to authenticated
  using(exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email'))));
 end if;
end$$;

create or replace function public.cga_valid_file_tags(p_tags text[])
returns boolean language sql immutable parallel safe set search_path='pg_catalog' as $$
 select p_tags is not null
  and cardinality(p_tags)<=8
  and array_position(p_tags,null) is null
  and not exists(
   select 1 from unnest(p_tags) as t(tag)
   where btrim(tag)='' or length(btrim(tag))>32 or tag<>btrim(tag) or tag !~ '^[[:alnum:]][[:alnum:] _-]*$'
  )
  and (select count(*)=count(distinct lower(tag)) from unnest(p_tags) as t(tag))
$$;
revoke all on function public.cga_valid_file_tags(text[]) from public,anon;
grant execute on function public.cga_valid_file_tags(text[]) to authenticated,service_role;

create table if not exists public.portfolio_crm_file_preferences(
 user_id uuid not null,
 file_id uuid not null references public.portfolio_crm_files(id) on delete cascade,
 favorite boolean not null default false,
 tags text[] not null default '{}'::text[],
 last_used_at timestamptz,
 updated_at timestamptz not null default clock_timestamp(),
 primary key(user_id,file_id),
 constraint portfolio_crm_file_preferences_tags_check check(public.cga_valid_file_tags(tags))
);
alter table public.portfolio_crm_file_preferences enable row level security;
revoke all on public.portfolio_crm_file_preferences from public,anon,authenticated;
grant select,insert,update,delete on public.portfolio_crm_file_preferences to authenticated,service_role;
create index if not exists portfolio_crm_file_preferences_favorites on public.portfolio_crm_file_preferences(user_id,file_id) where favorite;
create index if not exists portfolio_crm_file_preferences_recent on public.portfolio_crm_file_preferences(user_id,last_used_at desc) where last_used_at is not null;
create index if not exists portfolio_crm_file_preferences_tags on public.portfolio_crm_file_preferences using gin(tags);
do $$
begin
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='portfolio_crm_file_preferences' and policyname='Owner approved admin manages file preferences') then
  create policy "Owner approved admin manages file preferences" on public.portfolio_crm_file_preferences for all to authenticated
  using(user_id=(select auth.uid()) and exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email'))))
  with check(user_id=(select auth.uid()) and exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email'))));
 end if;
end$$;

create schema if not exists cga_mail_private;
revoke all on schema cga_mail_private from public,anon,authenticated,service_role;
create table if not exists public.portfolio_crm_mail_purge_audit(
 direction text not null check(direction in ('inbound','outbound')),
 message_id uuid not null,
 deleted_at timestamptz not null,
 deleted_by uuid not null,
 purged_at timestamptz not null default clock_timestamp(),
 reason text not null check(reason='retention_7d'),
 primary key(direction,message_id)
);
alter table public.portfolio_crm_mail_purge_audit enable row level security;
revoke all on public.portfolio_crm_mail_purge_audit from public,anon,authenticated,service_role;

create or replace function cga_mail_private.purge_expired_trash(p_limit integer default 100)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r record; inbound_purged integer:=0; outbound_purged integer:=0;
begin
 if current_user<>'postgres' then raise exception 'forbidden';end if;
 if p_limit is null or p_limit<1 or p_limit>500 then raise exception 'invalid_limit';end if;
 for r in
  select id,deleted_at,deleted_by from public.portfolio_crm_inbound
  where deleted_at is not null and deleted_at<=clock_timestamp()-interval '7 days'
  order by deleted_at,id limit p_limit for update skip locked
 loop
  insert into public.portfolio_crm_mail_purge_audit(direction,message_id,deleted_at,deleted_by,reason)
  values('inbound',r.id,r.deleted_at,r.deleted_by,'retention_7d') on conflict do nothing;
  delete from public.portfolio_crm_inbound where id=r.id;
  inbound_purged:=inbound_purged+1;
 end loop;
 for r in
  select id,deleted_at,deleted_by from public.portfolio_crm_mail
  where deleted_at is not null and deleted_at<=clock_timestamp()-interval '7 days'
    and status not in ('pending','uncertain')
  order by deleted_at,id limit p_limit for update skip locked
 loop
  insert into public.portfolio_crm_mail_purge_audit(direction,message_id,deleted_at,deleted_by,reason)
  values('outbound',r.id,r.deleted_at,r.deleted_by,'retention_7d') on conflict do nothing;
  delete from public.portfolio_crm_mail where id=r.id;
  outbound_purged:=outbound_purged+1;
 end loop;
 return jsonb_build_object('inbound_purged',inbound_purged,'outbound_purged',outbound_purged);
end$$;
revoke all on function cga_mail_private.purge_expired_trash(integer) from public,anon,authenticated,service_role;

do $$
begin
 if not exists(select 1 from cron.job where jobname='cga-crm-mail-trash-purge') then
  perform cron.schedule('cga-crm-mail-trash-purge','0 * * * *','select cga_mail_private.purge_expired_trash(100);');
 end if;
end$$;

commit;
