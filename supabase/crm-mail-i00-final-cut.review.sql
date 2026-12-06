begin;

-- One-to-one state tables keep mailbox controls separate from immutable message content.
create table if not exists public.portfolio_crm_inbound_state(
 message_id uuid primary key references public.portfolio_crm_inbound(id) on delete cascade,
 archived_at timestamptz,
 deleted_at timestamptz,
 deleted_by uuid,
 starred_at timestamptz,
 updated_at timestamptz not null default clock_timestamp(),
 constraint portfolio_crm_inbound_state_deleted_by_check check((deleted_at is null)=(deleted_by is null))
);
create table if not exists public.portfolio_crm_outbound_state(
 message_id uuid primary key references public.portfolio_crm_mail(id) on delete cascade,
 archived_at timestamptz,
 deleted_at timestamptz,
 deleted_by uuid,
 starred_at timestamptz,
 updated_at timestamptz not null default clock_timestamp(),
 constraint portfolio_crm_outbound_state_deleted_by_check check((deleted_at is null)=(deleted_by is null))
);
alter table public.portfolio_crm_inbound_state enable row level security;
alter table public.portfolio_crm_outbound_state enable row level security;
revoke all on public.portfolio_crm_inbound_state,public.portfolio_crm_outbound_state from public,anon,authenticated;
grant select,insert,update on public.portfolio_crm_inbound_state,public.portfolio_crm_outbound_state to authenticated,service_role;
create index if not exists portfolio_crm_inbound_state_trash on public.portfolio_crm_inbound_state(deleted_at,message_id) where deleted_at is not null;
create index if not exists portfolio_crm_inbound_state_starred on public.portfolio_crm_inbound_state(starred_at desc,message_id) where starred_at is not null and deleted_at is null;
create index if not exists portfolio_crm_inbound_state_archived on public.portfolio_crm_inbound_state(archived_at desc,message_id) where archived_at is not null and deleted_at is null;
create index if not exists portfolio_crm_outbound_state_trash on public.portfolio_crm_outbound_state(deleted_at,message_id) where deleted_at is not null;
create index if not exists portfolio_crm_outbound_state_starred on public.portfolio_crm_outbound_state(starred_at desc,message_id) where starred_at is not null and deleted_at is null;
create index if not exists portfolio_crm_outbound_state_archived on public.portfolio_crm_outbound_state(archived_at desc,message_id) where archived_at is not null and deleted_at is null;

do $$
begin
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='portfolio_crm_inbound_state' and policyname='Approved admins manage inbound mailbox state') then
  create policy "Approved admins manage inbound mailbox state" on public.portfolio_crm_inbound_state for all to authenticated
  using(exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email'))))
  with check(exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email'))));
 end if;
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='portfolio_crm_outbound_state' and policyname='Approved admins manage outbound mailbox state') then
  create policy "Approved admins manage outbound mailbox state" on public.portfolio_crm_outbound_state for all to authenticated
  using(exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email'))))
  with check(exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email'))));
 end if;
end$$;

-- Backfill state for existing messages and create it automatically for future inbound/outbound rows.
insert into public.portfolio_crm_inbound_state(message_id)
 select id from public.portfolio_crm_inbound on conflict(message_id) do nothing;
insert into public.portfolio_crm_outbound_state(message_id)
 select id from public.portfolio_crm_mail on conflict(message_id) do nothing;

create or replace function public.cga_ensure_mail_state()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_table_name='portfolio_crm_inbound' then
  insert into public.portfolio_crm_inbound_state(message_id) values(new.id) on conflict(message_id) do nothing;
 elsif tg_table_name='portfolio_crm_mail' then
  insert into public.portfolio_crm_outbound_state(message_id) values(new.id) on conflict(message_id) do nothing;
 end if;
 return new;
end$$;
revoke all on function public.cga_ensure_mail_state() from public,anon,authenticated;
grant execute on function public.cga_ensure_mail_state() to service_role;

create or replace function public.cga_touch_mail_state()
returns trigger language plpgsql security invoker set search_path='' as $$
begin new.updated_at:=clock_timestamp();return new;end$$;
revoke all on function public.cga_touch_mail_state() from public,anon,authenticated,service_role;

do $$
begin
 if not exists(select 1 from pg_trigger where tgrelid='public.portfolio_crm_inbound'::regclass and tgname='cga_inbound_state_after_insert' and not tgisinternal) then
  create trigger cga_inbound_state_after_insert after insert on public.portfolio_crm_inbound for each row execute function public.cga_ensure_mail_state();
 end if;
 if not exists(select 1 from pg_trigger where tgrelid='public.portfolio_crm_mail'::regclass and tgname='cga_outbound_state_after_insert' and not tgisinternal) then
  create trigger cga_outbound_state_after_insert after insert on public.portfolio_crm_mail for each row execute function public.cga_ensure_mail_state();
 end if;
 if not exists(select 1 from pg_trigger where tgrelid='public.portfolio_crm_inbound_state'::regclass and tgname='cga_inbound_state_touch' and not tgisinternal) then
  create trigger cga_inbound_state_touch before update on public.portfolio_crm_inbound_state for each row execute function public.cga_touch_mail_state();
 end if;
 if not exists(select 1 from pg_trigger where tgrelid='public.portfolio_crm_outbound_state'::regclass and tgname='cga_outbound_state_touch' and not tgisinternal) then
  create trigger cga_outbound_state_touch before update on public.portfolio_crm_outbound_state for each row execute function public.cga_touch_mail_state();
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

-- Category-aware overloads preserve the existing reservation functions and idempotency lock.
create or replace function public.reserve_portfolio_crm_general_mail(
 p_id uuid,p_actor uuid,p_recipient text,p_subject text,p_body text,p_reply uuid,p_sender text,p_categories text[]
) returns jsonb language plpgsql security invoker set search_path='pg_catalog' as $$
declare result jsonb; normalized text[]; existing text[];
begin
 if current_user<>'service_role' then raise exception 'forbidden';end if;
 if p_categories is null or cardinality(p_categories)<1 or cardinality(p_categories)>11 or array_position(p_categories,null) is not null then
  return jsonb_build_object('status','invalid_category');
 end if;
 if cardinality(p_categories)<>(select count(distinct c) from unnest(p_categories) as t(c)) then
  return jsonb_build_object('status','invalid_category');
 end if;
 if exists(select 1 from unnest(p_categories) as t(c) left join public.portfolio_crm_mail_categories cat on cat.category_id=c and cat.active where cat.category_id is null) then
  return jsonb_build_object('status','invalid_category');
 end if;
 select array_agg(c order by c) into normalized from unnest(p_categories) as t(c);
 result:=public.reserve_portfolio_crm_general_mail(p_id,p_actor,p_recipient,p_subject,p_body,p_reply,p_sender);
 select array_agg(category_id order by category_id) into existing from public.portfolio_crm_outbound_category_links where outbound_id=p_id;
 if existing is not null and existing is distinct from normalized then return jsonb_build_object('status','conflict');end if;
 if result->>'status'='reserved' and existing is null then
  insert into public.portfolio_crm_outbound_category_links(outbound_id,category_id,created_by)
  select p_id,c,p_actor from unnest(normalized) as t(c);
 end if;
 return result;
end$$;

create or replace function public.reserve_portfolio_crm_mail(
 p_id uuid,p_lead uuid,p_actor uuid,p_subject text,p_body text,p_context text,p_sender text,p_reply uuid,p_categories text[]
) returns jsonb language plpgsql security invoker set search_path='pg_catalog' as $$
declare result jsonb; normalized text[]; existing text[];
begin
 if current_user<>'service_role' then raise exception 'forbidden';end if;
 if p_categories is null or cardinality(p_categories)<1 or cardinality(p_categories)>11 or array_position(p_categories,null) is not null then
  return jsonb_build_object('status','invalid_category');
 end if;
 if cardinality(p_categories)<>(select count(distinct c) from unnest(p_categories) as t(c)) then
  return jsonb_build_object('status','invalid_category');
 end if;
 if exists(select 1 from unnest(p_categories) as t(c) left join public.portfolio_crm_mail_categories cat on cat.category_id=c and cat.active where cat.category_id is null) then
  return jsonb_build_object('status','invalid_category');
 end if;
 select array_agg(c order by c) into normalized from unnest(p_categories) as t(c);
 result:=public.reserve_portfolio_crm_mail(p_id,p_lead,p_actor,p_subject,p_body,p_context,p_sender,p_reply);
 select array_agg(category_id order by category_id) into existing from public.portfolio_crm_outbound_category_links where outbound_id=p_id;
 if existing is not null and existing is distinct from normalized then return jsonb_build_object('status','conflict');end if;
 if result->>'status'='reserved' and existing is null then
  insert into public.portfolio_crm_outbound_category_links(outbound_id,category_id,created_by)
  select p_id,c,p_actor from unnest(normalized) as t(c);
 end if;
 return result;
end$$;

revoke all on function public.reserve_portfolio_crm_general_mail(uuid,uuid,text,text,text,uuid,text,text[]) from public,anon,authenticated;
revoke all on function public.reserve_portfolio_crm_mail(uuid,uuid,uuid,text,text,text,text,uuid,text[]) from public,anon,authenticated;
grant execute on function public.reserve_portfolio_crm_general_mail(uuid,uuid,text,text,text,uuid,text,text[]) to service_role;
grant execute on function public.reserve_portfolio_crm_mail(uuid,uuid,uuid,text,text,text,text,uuid,text[]) to service_role;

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
  using(user_id=(select auth.uid())
    and exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email')))
    and exists(select 1 from public.portfolio_crm_files f where f.id=file_id and f.user_id=(select auth.uid())))
  with check(user_id=(select auth.uid())
    and exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email')))
    and exists(select 1 from public.portfolio_crm_files f where f.id=file_id and f.user_id=(select auth.uid())));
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
  select m.id,s.deleted_at,s.deleted_by
  from public.portfolio_crm_inbound m join public.portfolio_crm_inbound_state s on s.message_id=m.id
  where s.deleted_at is not null and s.deleted_at<=clock_timestamp()-interval '7 days'
  order by s.deleted_at,m.id limit p_limit for update of m,s skip locked
 loop
  insert into public.portfolio_crm_mail_purge_audit(direction,message_id,deleted_at,deleted_by,reason)
  values('inbound',r.id,r.deleted_at,r.deleted_by,'retention_7d') on conflict do nothing;
  delete from public.portfolio_crm_inbound where id=r.id;
  inbound_purged:=inbound_purged+1;
 end loop;
 for r in
  select m.id,s.deleted_at,s.deleted_by
  from public.portfolio_crm_mail m join public.portfolio_crm_outbound_state s on s.message_id=m.id
  where s.deleted_at is not null and s.deleted_at<=clock_timestamp()-interval '7 days'
    and m.status not in ('pending','uncertain')
  order by s.deleted_at,m.id limit p_limit for update of m,s skip locked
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
