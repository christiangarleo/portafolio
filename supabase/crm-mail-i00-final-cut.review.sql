begin;
-- The installed scheduler is a prerequisite, never silently omit its guards.
do $cga_require_scheduler$
begin
 if to_regclass('public.portfolio_crm_scheduled_mail') is null then raise exception 'schedule_catalog_missing';end if;
end$cga_require_scheduler$;

create schema if not exists cga_mail_private;
revoke all on schema cga_mail_private from public,anon,authenticated,service_role;
grant usage on schema cga_mail_private to authenticated;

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
 purged_at timestamptz,
 constraint cga_outbound_purged_requires_trash check(purged_at is null or deleted_at is not null),
 updated_at timestamptz not null default clock_timestamp(),
 constraint portfolio_crm_outbound_state_deleted_by_check check((deleted_at is null)=(deleted_by is null))
);
alter table public.portfolio_crm_inbound_state enable row level security;
alter table public.portfolio_crm_outbound_state enable row level security;
revoke all on public.portfolio_crm_inbound_state,public.portfolio_crm_outbound_state from public,anon,authenticated;
grant select on public.portfolio_crm_inbound_state,public.portfolio_crm_outbound_state to authenticated;
grant select,insert,update on public.portfolio_crm_inbound_state,public.portfolio_crm_outbound_state to service_role;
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
grant select on public.portfolio_crm_inbound_category_links,public.portfolio_crm_outbound_category_links to authenticated;
grant select,insert,delete on public.portfolio_crm_inbound_category_links,public.portfolio_crm_outbound_category_links to service_role;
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

-- Immutable reservation categories: never read the editable classification for idempotency.
create table if not exists public.portfolio_crm_mail_reservation_categories(
 message_id uuid primary key references public.portfolio_crm_mail(id) on delete restrict,
 category_ids text[] not null check(cardinality(category_ids) between 1 and 3 and array_position(category_ids,null) is null)
);
alter table public.portfolio_crm_mail_reservation_categories enable row level security;
revoke all on public.portfolio_crm_mail_reservation_categories from public,anon,authenticated,service_role;
grant select,insert on public.portfolio_crm_mail_reservation_categories to service_role;

-- Category-aware overloads preserve the existing reservation functions and idempotency lock.
create or replace function public.reserve_portfolio_crm_general_mail(
 p_id uuid,p_actor uuid,p_recipient text,p_subject text,p_body text,p_reply uuid,p_sender text,p_categories text[]
) returns jsonb language plpgsql security invoker set search_path='pg_catalog' as $$
declare result jsonb; normalized text[]; existing text[];
begin
 if current_user<>'service_role' then raise exception 'forbidden';end if;
 if p_categories is null or cardinality(p_categories)<1 or cardinality(p_categories)>3 or array_position(p_categories,null) is not null then
  return jsonb_build_object('status','invalid_category');
 end if;
 if cardinality(p_categories)<>(select count(distinct c) from unnest(p_categories) as t(c)) then
  return jsonb_build_object('status','invalid_category');
 end if;
 if exists(select 1 from unnest(p_categories) as t(c) left join public.portfolio_crm_mail_categories cat on cat.category_id=c and cat.active where cat.category_id is null) then
  return jsonb_build_object('status','invalid_category');
 end if;
 select array_agg(c order by c) into normalized from unnest(p_categories) as t(c);
 perform pg_advisory_xact_lock(120039871,20261127);
 if exists(select 1 from public.portfolio_crm_outbound_state where message_id=p_id and purged_at is not null) then return jsonb_build_object('status','conflict');end if;
 result:=public.reserve_portfolio_crm_general_mail(p_id,p_actor,p_recipient,p_subject,p_body,p_reply,p_sender);
 select category_ids into existing from public.portfolio_crm_mail_reservation_categories where message_id=p_id;
 if existing is not null and existing is distinct from normalized then return jsonb_build_object('status','conflict');end if;
 if result->>'status'='reserved' and existing is null then
  insert into public.portfolio_crm_mail_reservation_categories(message_id,category_ids) values(p_id,normalized);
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
 if p_categories is null or cardinality(p_categories)<1 or cardinality(p_categories)>3 or array_position(p_categories,null) is not null then
  return jsonb_build_object('status','invalid_category');
 end if;
 if cardinality(p_categories)<>(select count(distinct c) from unnest(p_categories) as t(c)) then
  return jsonb_build_object('status','invalid_category');
 end if;
 if exists(select 1 from unnest(p_categories) as t(c) left join public.portfolio_crm_mail_categories cat on cat.category_id=c and cat.active where cat.category_id is null) then
  return jsonb_build_object('status','invalid_category');
 end if;
 select array_agg(c order by c) into normalized from unnest(p_categories) as t(c);
 perform pg_advisory_xact_lock(120039871,20261127);
 if exists(select 1 from public.portfolio_crm_outbound_state where message_id=p_id and purged_at is not null) then return jsonb_build_object('status','conflict');end if;
 result:=public.reserve_portfolio_crm_mail(p_id,p_lead,p_actor,p_subject,p_body,p_context,p_sender,p_reply);
 select category_ids into existing from public.portfolio_crm_mail_reservation_categories where message_id=p_id;
 if existing is not null and existing is distinct from normalized then return jsonb_build_object('status','conflict');end if;
 if result->>'status'='reserved' and existing is null then
  insert into public.portfolio_crm_mail_reservation_categories(message_id,category_ids) values(p_id,normalized);
  insert into public.portfolio_crm_outbound_category_links(outbound_id,category_id,created_by)
  select p_id,c,p_actor from unnest(normalized) as t(c);
 end if;
 return result;
end$$;

revoke all on function public.reserve_portfolio_crm_general_mail(uuid,uuid,text,text,text,uuid,text,text[]) from public,anon,authenticated;
revoke all on function public.reserve_portfolio_crm_mail(uuid,uuid,uuid,text,text,text,text,uuid,text[]) from public,anon,authenticated;
grant execute on function public.reserve_portfolio_crm_general_mail(uuid,uuid,text,text,text,uuid,text,text[]) to service_role;
grant execute on function public.reserve_portfolio_crm_mail(uuid,uuid,uuid,text,text,text,text,uuid,text[]) to service_role;

-- Authenticated mailbox query and reversible state/category operations.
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

create table if not exists public.portfolio_crm_inbound_personal_tags(
 user_id uuid not null,
 message_id uuid not null references public.portfolio_crm_inbound_state(message_id) on delete cascade,
 tags text[] not null check(public.cga_valid_file_tags(tags) and cardinality(tags)>0),
 updated_at timestamptz not null default clock_timestamp(),
 primary key(user_id,message_id)
);
alter table public.portfolio_crm_inbound_personal_tags enable row level security;
revoke all on public.portfolio_crm_inbound_personal_tags from public,anon,authenticated,service_role;
grant select on public.portfolio_crm_inbound_personal_tags to authenticated;
create index if not exists cga_inbound_personal_tags_message on public.portfolio_crm_inbound_personal_tags(message_id);
do $cga_tags_policy$
begin
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='portfolio_crm_inbound_personal_tags' and policyname='Owner approved admin reads personal mail tags') then
  create policy "Owner approved admin reads personal mail tags" on public.portfolio_crm_inbound_personal_tags for select to authenticated
  using(user_id=(select auth.uid()) and exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email')))
    and exists(select 1 from public.portfolio_crm_inbound_state s where s.message_id=portfolio_crm_inbound_personal_tags.message_id));
 end if;
end$cga_tags_policy$;

create table if not exists public.portfolio_crm_outbound_personal_tags(
 user_id uuid not null,
 message_id uuid not null references public.portfolio_crm_outbound_state(message_id) on delete cascade,
 tags text[] not null check(public.cga_valid_file_tags(tags) and cardinality(tags)>0),
 updated_at timestamptz not null default clock_timestamp(),
 primary key(user_id,message_id)
);
alter table public.portfolio_crm_outbound_personal_tags enable row level security;
revoke all on public.portfolio_crm_outbound_personal_tags from public,anon,authenticated,service_role;
grant select on public.portfolio_crm_outbound_personal_tags to authenticated;
create index if not exists cga_outbound_personal_tags_message on public.portfolio_crm_outbound_personal_tags(message_id);
do $cga_tags_policy$
begin
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='portfolio_crm_outbound_personal_tags' and policyname='Owner approved admin reads personal mail tags') then
  create policy "Owner approved admin reads personal mail tags" on public.portfolio_crm_outbound_personal_tags for select to authenticated
  using(user_id=(select auth.uid()) and exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email')))
    and exists(select 1 from public.portfolio_crm_outbound_state s where s.message_id=portfolio_crm_outbound_personal_tags.message_id and s.purged_at is null));
 end if;
end$cga_tags_policy$;

-- Owner-only personal metadata. Serialize against existing state/purge operations.
create or replace function cga_mail_private.set_personal_mail_tags(p_direction text,p_message_id uuid,p_tags text[])
returns jsonb language plpgsql security definer set search_path='' as $cga_tags_write$
declare actor uuid:=(select auth.uid());
begin
 if actor is null or not exists(select 1 from public.portfolio_cv_admins a where a.user_id=actor and lower(a.approved_email)=lower((select auth.jwt()->>'email'))) then raise exception 'forbidden';end if;
 if p_direction is null or p_direction not in ('inbound','outbound') or p_message_id is null or not public.cga_valid_file_tags(p_tags) then raise exception 'invalid_personal_tags';end if;
 perform pg_advisory_xact_lock(120039871,20261127);
 if p_direction='inbound' then
  if not exists(select 1 from public.portfolio_crm_inbound_state s where s.message_id=p_message_id and s.deleted_at is null) then raise exception 'message_not_available';end if;
  if cardinality(p_tags)=0 then
   delete from public.portfolio_crm_inbound_personal_tags where user_id=actor and message_id=p_message_id;
  else
   insert into public.portfolio_crm_inbound_personal_tags(user_id,message_id,tags) values(actor,p_message_id,p_tags)
   on conflict(user_id,message_id) do update set tags=excluded.tags,updated_at=clock_timestamp();
  end if;
 else
  if not exists(select 1 from public.portfolio_crm_outbound_state s where s.message_id=p_message_id and s.deleted_at is null and s.purged_at is null) then raise exception 'message_not_available';end if;
  if cardinality(p_tags)=0 then
   delete from public.portfolio_crm_outbound_personal_tags where user_id=actor and message_id=p_message_id;
  else
   insert into public.portfolio_crm_outbound_personal_tags(user_id,message_id,tags) values(actor,p_message_id,p_tags)
   on conflict(user_id,message_id) do update set tags=excluded.tags,updated_at=clock_timestamp();
  end if;
 end if;
 return jsonb_build_object('tags',to_jsonb(p_tags));
end$cga_tags_write$;
revoke all on function cga_mail_private.set_personal_mail_tags(text,uuid,text[]) from public,anon,authenticated,service_role;
grant execute on function cga_mail_private.set_personal_mail_tags(text,uuid,text[]) to authenticated;
create or replace function public.cga_mailbox_set_personal_tags(p_direction text,p_message_id uuid,p_tags text[])
returns jsonb language sql security invoker set search_path='' as $cga_tags_api$
 select cga_mail_private.set_personal_mail_tags(p_direction,p_message_id,p_tags)
$cga_tags_api$;
revoke all on function public.cga_mailbox_set_personal_tags(text,uuid,text[]) from public,anon,authenticated,service_role;
grant execute on function public.cga_mailbox_set_personal_tags(text,uuid,text[]) to authenticated;

create or replace function public.cga_mailbox_personal_tag_catalog()
returns jsonb language plpgsql stable security invoker set search_path='' as $cga_tag_catalog$
declare result jsonb;
begin
 if (select auth.uid()) is null or not exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email'))) then raise exception 'forbidden';end if;
 select coalesce(jsonb_agg(t.name order by lower(t.name)),'[]'::jsonb) into result from (
  select min(tag) as name from (
   select unnest(tags) as tag from public.portfolio_crm_inbound_personal_tags
   union all
   select unnest(tags) from public.portfolio_crm_outbound_personal_tags
  ) all_tags group by lower(tag)
 ) t;
 return result;
end$cga_tag_catalog$;
revoke all on function public.cga_mailbox_personal_tag_catalog() from public,anon,authenticated,service_role;
grant execute on function public.cga_mailbox_personal_tag_catalog() to authenticated;

-- Shared typed reply graph; no subject/contact inference, no content or CCO.
create or replace function cga_mail_private.mail_thread_edges()
returns table(src_direction text,src_id uuid,dst_direction text,dst_id uuid)
language sql stable security invoker set search_path='' as $cga_edges$
 with visible as materialized (
  select 'inbound'::text as direction,m.id,m.outbound_id as parent_id
  from public.portfolio_crm_inbound m join public.portfolio_crm_inbound_state s on s.message_id=m.id
  where s.deleted_at is null
  union all
  select 'outbound'::text,m.id,m.in_reply_to
  from public.portfolio_crm_mail m join public.portfolio_crm_outbound_state s on s.message_id=m.id
  where s.deleted_at is null and s.purged_at is null and m.status='accepted'
 ), links as (
  select a.direction as src_direction,a.id as src_id,b.direction as dst_direction,b.id as dst_id
  from visible a join visible b on b.id=a.parent_id and b.direction<>a.direction
  where exists(select 1 from public.portfolio_cv_admins adm where adm.user_id=(select auth.uid()) and lower(adm.approved_email)=lower((select auth.jwt()->>'email')))
 )
 select src_direction,src_id,dst_direction,dst_id from links
 union
 select dst_direction,dst_id,src_direction,src_id from links
$cga_edges$;
revoke all on function cga_mail_private.mail_thread_edges() from public,anon,authenticated,service_role;
grant execute on function cga_mail_private.mail_thread_edges() to authenticated;

create or replace function public.cga_mailbox_list_personal(
 p_view text,p_account text,p_category text,p_unassigned boolean,p_search text,
 p_limit integer,p_offset integer,p_grouped boolean,p_thread_key text,p_tag text,p_include_tags boolean
) returns jsonb
language plpgsql stable security invoker set search_path='' as $cga_grouped$
declare result jsonb; term text:=nullif(btrim(p_search),'');
begin
 if (select auth.uid()) is null or not exists(
  select 1 from public.portfolio_cv_admins a
  where a.user_id=(select auth.uid())
    and lower(a.approved_email)=lower((select auth.jwt()->>'email'))
 ) then raise exception 'forbidden';end if;
 if p_view is null or p_view not in ('received','unread','sent','starred','archived','trash','pending') then raise exception 'invalid_view';end if;
 p_unassigned:=coalesce(p_unassigned,false);
 if p_account is not null and p_account not in ('hola@christianarleo.com','correo@christianarleo.com') then raise exception 'invalid_account';end if;
 if p_category is not null and not exists(select 1 from public.portfolio_crm_mail_categories c where c.category_id=p_category and c.active) then raise exception 'invalid_category';end if;
 if p_limit is null or p_limit<1 or p_limit>100 or p_offset is null or p_offset<0 or p_offset>50000 then raise exception 'invalid_page';end if;
 if term is not null and length(term)>200 then raise exception 'invalid_search';end if;
 if p_include_tags is null or (p_tag is not null and (not p_include_tags or not public.cga_valid_file_tags(array[p_tag]))) then raise exception 'invalid_personal_tags';end if;
 if p_grouped is null or (not p_grouped and p_thread_key is not null)
  or (p_grouped and p_view='trash')
  or (p_thread_key is not null and p_thread_key !~ '^(inbound|outbound):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then raise exception 'invalid_grouping';end if;
 with recursive messages as (
  select m.id as message_id,'inbound'::text as direction,m.lead_id,m.sender,
   array_to_string(m.recipients,', ') as recipient,m.recipients,m.subject,m.body,
   m.body_limited,m.attachment_count,m.read_at,null::text as status,m.received_at as created_at,
   s.archived_at,s.deleted_at,s.starred_at,
   coalesce(array_agg(l.category_id order by c.sort_order) filter(where l.category_id is not null),array[]::text[]) as category_ids,
   coalesce(array_agg(c.name order by c.sort_order) filter(where l.category_id is not null),array[]::text[]) as category_names
  from public.portfolio_crm_inbound m
  join public.portfolio_crm_inbound_state s on s.message_id=m.id
  left join public.portfolio_crm_inbound_category_links l on l.inbound_id=m.id
  left join public.portfolio_crm_mail_categories c on c.category_id=l.category_id
  group by m.id,s.archived_at,s.deleted_at,s.starred_at
  union all
  select m.id as message_id,'outbound'::text as direction,m.lead_id,m.sender,
   m.recipient as recipient,array[m.recipient]::text[] as recipients,m.subject,m.body,
   false as body_limited,0 as attachment_count,null::timestamptz as read_at,m.status,m.created_at,
   s.archived_at,s.deleted_at,s.starred_at,
   coalesce(array_agg(l.category_id order by c.sort_order) filter(where l.category_id is not null),array[]::text[]) as category_ids,
   coalesce(array_agg(c.name order by c.sort_order) filter(where l.category_id is not null),array[]::text[]) as category_names
  from public.portfolio_crm_mail m
  join public.portfolio_crm_outbound_state s on s.message_id=m.id
  left join public.portfolio_crm_outbound_category_links l on l.outbound_id=m.id
  left join public.portfolio_crm_mail_categories c on c.category_id=l.category_id
  where s.purged_at is null
  group by m.id,s.archived_at,s.deleted_at,s.starred_at
 ), annotated as (
  select m.*,case when p_include_tags then coalesce(case when m.direction='inbound' then i.tags else o.tags end,array[]::text[]) else array[]::text[] end as personal_tags
  from messages m
  left join public.portfolio_crm_inbound_personal_tags i on p_include_tags and m.direction='inbound' and i.message_id=m.message_id and i.user_id=(select auth.uid())
  left join public.portfolio_crm_outbound_personal_tags o on p_include_tags and m.direction='outbound' and o.message_id=m.message_id and o.user_id=(select auth.uid())
 ), filtered as (
  select * from annotated x
  where
   ((p_view='received' and x.direction='inbound' and x.deleted_at is null and x.archived_at is null)
    or (p_view='unread' and x.direction='inbound' and x.read_at is null and x.deleted_at is null and x.archived_at is null)
    or (p_view='sent' and x.direction='outbound' and x.deleted_at is null and x.archived_at is null)
    or (p_view='starred' and x.starred_at is not null and x.deleted_at is null)
    or (p_view='archived' and x.archived_at is not null and x.deleted_at is null)
    or (p_view='trash' and x.deleted_at is not null)
    or (p_view='pending' and x.direction='inbound' and cardinality(x.category_ids)=0 and x.deleted_at is null and x.archived_at is null))
   and (p_account is null or case when x.direction='inbound' then p_account=any(x.recipients) else x.sender=p_account end)
   and (p_category is null or p_category=any(x.category_ids))
   and (p_tag is null or exists(select 1 from unnest(x.personal_tags) t(tag) where lower(t.tag)=lower(p_tag)))
   and (not p_unassigned or (x.direction='inbound' and x.lead_id is null))
   and (term is null or position(lower(term) in lower(concat_ws(' ',x.sender,x.recipient,x.subject,x.body)))>0)
 ), edges as materialized (
  select * from cga_mail_private.mail_thread_edges() where p_grouped
 ), reach(seed_direction,seed_id,direction,id) as (
  -- Full list still resolves all matching components. Drilldown traverses only the
  -- requested canonical component once, even if the canonical anchor is not in the filtered view.
  (select f.direction,f.message_id,f.direction,f.message_id from filtered f where p_grouped and p_thread_key is null
   union all
   select split_part(p_thread_key,':',1),split_part(p_thread_key,':',2)::uuid,
          split_part(p_thread_key,':',1),split_part(p_thread_key,':',2)::uuid
   where p_grouped and p_thread_key is not null)
  union
  select r.seed_direction,r.seed_id,e.dst_direction,e.dst_id from reach r join edges e on e.src_direction=r.direction and e.src_id=r.id
 ), requested_key as (
  select min(direction||':'||id::text) as thread_key from reach where p_thread_key is not null
 ), thread_keys as (
  select seed_direction,seed_id,min(direction||':'||id::text) as thread_key from reach where p_thread_key is null group by seed_direction,seed_id
  union all
  select r.direction,r.id,k.thread_key from reach r cross join requested_key k where p_thread_key is not null and k.thread_key=p_thread_key
 ), ranked as (
  select f.*,k.thread_key,count(*) over(partition by k.thread_key) as matching_count,
   count(*) filter(where f.direction='inbound' and f.read_at is null) over(partition by k.thread_key) as matching_unread,
   row_number() over(partition by k.thread_key order by f.created_at desc,f.message_id desc,f.direction) as thread_rank
  from filtered f join thread_keys k on k.seed_direction=f.direction and k.seed_id=f.message_id
 ), grouped_filtered as (
  select * from ranked r where (p_thread_key is null and r.thread_rank=1) or r.thread_key=p_thread_key
 )
 select case when p_grouped then jsonb_build_object(
  'total',(select count(*) from grouped_filtered),
  'items',coalesce((select jsonb_agg(to_jsonb(page)-'thread_rank'-(case when p_include_tags then '__unused' else 'personal_tags' end) order by page.created_at desc,page.message_id desc,page.direction)
    from (select * from grouped_filtered order by created_at desc,message_id desc,direction limit p_limit offset p_offset) page),'[]'::jsonb)
 ) else jsonb_build_object(
  'total',(select count(*) from filtered),
  'items',coalesce((select jsonb_agg(to_jsonb(page)-(case when p_include_tags then '__unused' else 'personal_tags' end) order by page.created_at desc,page.message_id desc)
    from (select * from filtered order by created_at desc,message_id desc limit p_limit offset p_offset) page),'[]'::jsonb)
 ) end into result;
 return result;
end$cga_grouped$;
revoke all on function public.cga_mailbox_list_personal(text,text,text,boolean,text,integer,integer,boolean,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.cga_mailbox_list_personal(text,text,text,boolean,text,integer,integer,boolean,text,text,boolean) to authenticated;
create or replace function public.cga_mailbox_list_grouped(
 p_view text,p_account text,p_category text,p_unassigned boolean,p_search text,
 p_limit integer,p_offset integer,p_grouped boolean,p_thread_key text
) returns jsonb language sql stable security invoker set search_path='' as $cga_grouped_wrapper$
 select public.cga_mailbox_list_personal(p_view,p_account,p_category,p_unassigned,p_search,p_limit,p_offset,p_grouped,p_thread_key,null,false)
$cga_grouped_wrapper$;
revoke all on function public.cga_mailbox_list_grouped(text,text,text,boolean,text,integer,integer,boolean,text) from public,anon,authenticated,service_role;
grant execute on function public.cga_mailbox_list_grouped(text,text,text,boolean,text,integer,integer,boolean,text) to authenticated;


create or replace function public.cga_mailbox_list(
 p_view text default 'received',
 p_account text default null,
 p_category text default null,
 p_unassigned boolean default false,
 p_search text default null,
 p_limit integer default 30,
 p_offset integer default 0
) returns jsonb
language plpgsql stable security invoker set search_path='' as $cga_legacy_list$
begin
 return public.cga_mailbox_list_grouped(p_view,p_account,p_category,p_unassigned,p_search,p_limit,p_offset,false,null);
end$cga_legacy_list$;

create or replace function cga_mail_private.cga_mailbox_update_states(
 p_action text,
 p_inbound_ids uuid[] default '{}'::uuid[],
 p_outbound_ids uuid[] default '{}'::uuid[]
) returns jsonb
language plpgsql security definer set search_path='' as $$
declare in_ids uuid[]:=coalesce(p_inbound_ids,'{}'::uuid[]);out_ids uuid[]:=coalesce(p_outbound_ids,'{}'::uuid[]);affected integer;changed integer:=0;
begin
 if (select auth.uid()) is null or not exists(
  select 1 from public.portfolio_cv_admins a
  where a.user_id=(select auth.uid())
    and lower(a.approved_email)=lower((select auth.jwt()->>'email'))
 ) then raise exception 'forbidden';end if;
 if p_action is null or p_action not in ('read','unread','star','unstar','archive','unarchive','trash','restore') then raise exception 'invalid_action';end if;
 if cardinality(in_ids)+cardinality(out_ids)<1 or cardinality(in_ids)+cardinality(out_ids)>100
  or array_position(in_ids,null::uuid) is not null or array_position(out_ids,null::uuid) is not null
  or cardinality(in_ids)<>(select count(distinct x) from unnest(in_ids) as t(x))
  or cardinality(out_ids)<>(select count(distinct x) from unnest(out_ids) as t(x)) then raise exception 'invalid_message_ids';end if;
 -- Lock order: reserve/purge lock before any message/state row lock.
 perform pg_advisory_xact_lock(120039871,20261127);
 if p_action in ('read','unread') then
  if cardinality(out_ids)>0 then raise exception 'read_state_is_inbound_only';end if;
  update public.portfolio_crm_inbound set read_at=case when p_action='read' then clock_timestamp() else null end where id=any(in_ids);
  get diagnostics affected=row_count;
  if affected<>cardinality(in_ids) then raise exception 'message_not_found_or_forbidden';end if;
  return jsonb_build_object('updated',affected,'action',p_action);
 end if;
 if p_action='trash' and exists(select 1 from public.portfolio_crm_mail where id=any(out_ids) and status in ('pending','uncertain')) then
  raise exception 'unresolved_delivery';
 end if;
 if p_action='restore' and (
  exists(select 1 from public.portfolio_crm_inbound_state where message_id=any(in_ids) and deleted_at<=clock_timestamp()-interval '7 days')
  or exists(select 1 from public.portfolio_crm_outbound_state where message_id=any(out_ids) and deleted_at<=clock_timestamp()-interval '7 days')
 ) then raise exception 'trash_expired';end if;
 if cardinality(in_ids)>0 then
  if p_action='star' then update public.portfolio_crm_inbound_state set starred_at=coalesce(starred_at,clock_timestamp()) where message_id=any(in_ids) and deleted_at is null;
  elsif p_action='unstar' then update public.portfolio_crm_inbound_state set starred_at=null where message_id=any(in_ids) and deleted_at is null;
  elsif p_action='archive' then update public.portfolio_crm_inbound_state set archived_at=coalesce(archived_at,clock_timestamp()) where message_id=any(in_ids) and deleted_at is null;
  elsif p_action='unarchive' then update public.portfolio_crm_inbound_state set archived_at=null where message_id=any(in_ids) and deleted_at is null;
  elsif p_action='trash' then update public.portfolio_crm_inbound_state set deleted_at=clock_timestamp(),deleted_by=(select auth.uid()) where message_id=any(in_ids) and deleted_at is null;
  elsif p_action='restore' then update public.portfolio_crm_inbound_state set deleted_at=null,deleted_by=null where message_id=any(in_ids) and deleted_at is not null and deleted_at>clock_timestamp()-interval '7 days';
  end if;
  get diagnostics affected=row_count;
  if affected<>cardinality(in_ids) then raise exception 'message_not_found_or_forbidden';end if;
  changed:=changed+affected;
 end if;
 if cardinality(out_ids)>0 then
  if p_action='star' then update public.portfolio_crm_outbound_state set starred_at=coalesce(starred_at,clock_timestamp()) where message_id=any(out_ids) and deleted_at is null;
  elsif p_action='unstar' then update public.portfolio_crm_outbound_state set starred_at=null where message_id=any(out_ids) and deleted_at is null;
  elsif p_action='archive' then update public.portfolio_crm_outbound_state set archived_at=coalesce(archived_at,clock_timestamp()) where message_id=any(out_ids) and deleted_at is null;
  elsif p_action='unarchive' then update public.portfolio_crm_outbound_state set archived_at=null where message_id=any(out_ids) and deleted_at is null;
  elsif p_action='trash' then update public.portfolio_crm_outbound_state set deleted_at=clock_timestamp(),deleted_by=(select auth.uid()) where message_id=any(out_ids) and deleted_at is null;
  elsif p_action='restore' then update public.portfolio_crm_outbound_state set deleted_at=null,deleted_by=null where message_id=any(out_ids) and deleted_at is not null and deleted_at>clock_timestamp()-interval '7 days';
  end if;
  get diagnostics affected=row_count;
  if affected<>cardinality(out_ids) then raise exception 'message_not_found_or_forbidden';end if;
  changed:=changed+affected;
 end if;
 return jsonb_build_object('updated',changed,'action',p_action);
end$$;

revoke all on function cga_mail_private.cga_mailbox_update_states(text,uuid[],uuid[]) from public,anon,authenticated,service_role;
grant execute on function cga_mail_private.cga_mailbox_update_states(text,uuid[],uuid[]) to authenticated;
create or replace function public.cga_mailbox_update_states(
 p_action text,
 p_inbound_ids uuid[] default '{}'::uuid[],
 p_outbound_ids uuid[] default '{}'::uuid[]
) returns jsonb
language sql security invoker set search_path='' as $$
 select cga_mail_private.cga_mailbox_update_states(p_action,p_inbound_ids,p_outbound_ids)
$$;

create or replace function cga_mail_private.cga_mailbox_set_categories(
 p_inbound_ids uuid[] default '{}'::uuid[],
 p_outbound_ids uuid[] default '{}'::uuid[],
 p_categories text[] default '{}'::text[]
) returns jsonb
language plpgsql security definer set search_path='' as $$
declare in_ids uuid[]:=coalesce(p_inbound_ids,'{}'::uuid[]);out_ids uuid[]:=coalesce(p_outbound_ids,'{}'::uuid[]);cats text[]:=coalesce(p_categories,'{}'::text[]);affected integer;
begin
 if (select auth.uid()) is null or not exists(
  select 1 from public.portfolio_cv_admins a
  where a.user_id=(select auth.uid())
    and lower(a.approved_email)=lower((select auth.jwt()->>'email'))
 ) then raise exception 'forbidden';end if;
 if cardinality(in_ids)+cardinality(out_ids)<1 or cardinality(in_ids)+cardinality(out_ids)>100
  or array_position(in_ids,null::uuid) is not null or array_position(out_ids,null::uuid) is not null
  or cardinality(in_ids)<>(select count(distinct x) from unnest(in_ids) as t(x))
  or cardinality(out_ids)<>(select count(distinct x) from unnest(out_ids) as t(x)) then raise exception 'invalid_message_ids';end if;
 if cardinality(cats)>3 or array_position(cats,null::text) is not null
  or cardinality(cats)<>(select count(distinct x) from unnest(cats) as t(x))
  or (cardinality(out_ids)>0 and cardinality(cats)=0) then raise exception 'invalid_categories';end if;
 if cardinality(cats)<>(select count(*) from public.portfolio_crm_mail_categories where category_id=any(cats) and active) then raise exception 'invalid_categories';end if;
 -- Same transaction lock as reservation, purge and other administrative mutations.
 perform pg_advisory_xact_lock(120039871,20261127);
 if cardinality(in_ids)>0 and (select count(*) from public.portfolio_crm_inbound where id=any(in_ids))<>cardinality(in_ids) then raise exception 'message_not_found_or_forbidden';end if;
 if cardinality(out_ids)>0 and (select count(*) from public.portfolio_crm_mail where id=any(out_ids))<>cardinality(out_ids) then raise exception 'message_not_found_or_forbidden';end if;
 -- Serialize edits of the same message and reject classification in trash.
 perform 1 from public.portfolio_crm_inbound_state where message_id=any(in_ids) order by message_id for update;
 perform 1 from public.portfolio_crm_outbound_state where message_id=any(out_ids) order by message_id for update;
 if exists(select 1 from public.portfolio_crm_inbound_state where message_id=any(in_ids) and deleted_at is not null) or exists(select 1 from public.portfolio_crm_outbound_state where message_id=any(out_ids) and deleted_at is not null) then raise exception 'message_in_trash';end if;
 if cardinality(in_ids)>0 then
  delete from public.portfolio_crm_inbound_category_links where inbound_id=any(in_ids);
  insert into public.portfolio_crm_inbound_category_links(inbound_id,category_id,created_by)
   select i.id,c.category_id,(select auth.uid()) from unnest(in_ids) as i(id) cross join unnest(cats) as c(category_id);
 end if;
 if cardinality(out_ids)>0 then
  delete from public.portfolio_crm_outbound_category_links where outbound_id=any(out_ids);
  insert into public.portfolio_crm_outbound_category_links(outbound_id,category_id,created_by)
   select i.id,c.category_id,(select auth.uid()) from unnest(out_ids) as i(id) cross join unnest(cats) as c(category_id);
 end if;
 return jsonb_build_object('inbound_updated',cardinality(in_ids),'outbound_updated',cardinality(out_ids),'categories',cats);
end$$;

revoke all on function cga_mail_private.cga_mailbox_set_categories(uuid[],uuid[],text[]) from public,anon,authenticated,service_role;
grant execute on function cga_mail_private.cga_mailbox_set_categories(uuid[],uuid[],text[]) to authenticated;
create or replace function public.cga_mailbox_set_categories(
 p_inbound_ids uuid[] default '{}'::uuid[],
 p_outbound_ids uuid[] default '{}'::uuid[],
 p_categories text[] default '{}'::text[]
) returns jsonb
language sql security invoker set search_path='' as $$
 select cga_mail_private.cga_mailbox_set_categories(p_inbound_ids,p_outbound_ids,p_categories)
$$;

revoke all on function public.cga_mailbox_list(text,text,text,boolean,text,integer,integer) from public,anon;
revoke all on function public.cga_mailbox_update_states(text,uuid[],uuid[]) from public,anon;
revoke all on function public.cga_mailbox_set_categories(uuid[],uuid[],text[]) from public,anon;
grant execute on function public.cga_mailbox_list(text,text,text,boolean,text,integer,integer) to authenticated;
grant execute on function public.cga_mailbox_update_states(text,uuid[],uuid[]) to authenticated;
grant execute on function public.cga_mailbox_set_categories(uuid[],uuid[],text[]) to authenticated;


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

create table if not exists public.portfolio_crm_mail_purge_audit(
 direction text not null check(direction in ('inbound','outbound')),
 message_id uuid not null,
 deleted_at timestamptz not null,
 deleted_by uuid not null,
 purged_at timestamptz not null default clock_timestamp(),
 provider_fingerprint bytea,
 constraint cga_purge_provider_fingerprint_check check(direction='inbound' or provider_fingerprint is null),
 reason text not null check(reason='retention_7d'),
 primary key(direction,message_id)
);
alter table public.portfolio_crm_mail_purge_audit enable row level security;
revoke all on public.portfolio_crm_mail_purge_audit from public,anon,authenticated,service_role;


-- Tombstones have no message body or address; reject replay through every insert path, including legacy RPCs.
create unique index if not exists cga_mail_purge_provider_unique on public.portfolio_crm_mail_purge_audit(provider_fingerprint) where provider_fingerprint is not null;
create or replace function cga_mail_private.prevent_retired_message_insert()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(120039871,20261127);
 if tg_table_name='portfolio_crm_mail' then
  if exists(select 1 from public.portfolio_crm_mail_purge_audit where direction='outbound' and message_id=new.id) then
   raise exception 'cga_retired_mail_id' using errcode='P0001';
  end if;
 elsif tg_table_name='portfolio_crm_inbound' then
  if exists(select 1 from public.portfolio_crm_mail_purge_audit where direction='inbound' and (message_id=new.id or provider_fingerprint=sha256(convert_to(new.provider_email_id::uuid::text,'UTF8')))) then
   raise exception 'cga_retired_inbound_id' using errcode='P0001';
  end if;
 end if;
 return new;
end$$;
revoke all on function cga_mail_private.prevent_retired_message_insert() from public,anon,authenticated,service_role;
drop trigger if exists cga_retired_mail_guard on public.portfolio_crm_mail;
create trigger cga_retired_mail_guard before insert on public.portfolio_crm_mail for each row execute function cga_mail_private.prevent_retired_message_insert();
drop trigger if exists cga_retired_inbound_guard on public.portfolio_crm_inbound;
create trigger cga_retired_inbound_guard before insert on public.portfolio_crm_inbound for each row execute function cga_mail_private.prevent_retired_message_insert();

-- Service-only terminal replay lookup. A signed webhook calls it before reading provider content.
grant select on public.portfolio_crm_mail_purge_audit to service_role;

-- Explicit opposition/suppression is distinct from a recruitment workflow preference.
-- An authorized operator records evidence; browser and service cannot mutate it.
create table if not exists public.portfolio_crm_recipient_suppressions(
 address text primary key check(address=lower(btrim(address))) check(length(address) between 3 and 254),
 reason text not null check(reason in ('opposition','withdrawal','provider_suppression')),
 evidence_id uuid not null,
 recorded_by uuid not null,
 recorded_at timestamptz not null default clock_timestamp()
);
alter table public.portfolio_crm_recipient_suppressions enable row level security;
revoke all on public.portfolio_crm_recipient_suppressions from public,anon,authenticated,service_role;
grant select on public.portfolio_crm_recipient_suppressions to service_role;
create or replace function cga_mail_private.serialize_suppression()
returns trigger language plpgsql security invoker set search_path='' as $cga_suppression$
begin
 perform pg_advisory_xact_lock(120039871,20261127);
 if tg_op='DELETE' then return old;end if;
 return new;
end$cga_suppression$;
revoke all on function cga_mail_private.serialize_suppression() from public,anon,authenticated,service_role;
drop trigger if exists cga_suppression_serialization on public.portfolio_crm_recipient_suppressions;
create trigger cga_suppression_serialization before insert or update or delete on public.portfolio_crm_recipient_suppressions
 for each row execute function cga_mail_private.serialize_suppression();

-- Same transaction lock as purge: pending references cannot be created after retirement.
-- Invoker permissions and existing inbound RLS apply.
create or replace function cga_mail_private.guard_reply_reference()
returns trigger language plpgsql security invoker set search_path='' as $cga_reply_guard$
declare ref text;
begin
 if tg_table_name='portfolio_crm_drafts' then ref:=new.payload->>'reply';
 elsif tg_table_name='portfolio_crm_scheduled_mail' then
  if new.status not in ('scheduled','dispatching','uncertain') then return new;end if;
  ref:=new.payload->>'in_reply_to';
 end if;
 if ref is null then return new;end if;
 if ref !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'cga_invalid_reply' using errcode='P0001';end if;
 perform pg_advisory_xact_lock(120039871,20261127);
 if not exists(select 1 from public.portfolio_crm_inbound where id=ref::uuid) then raise exception 'cga_invalid_reply' using errcode='P0001';end if;
 return new;
end$cga_reply_guard$;
revoke all on function cga_mail_private.guard_reply_reference() from public,anon,authenticated,service_role;
drop trigger if exists cga_draft_reply_guard on public.portfolio_crm_drafts;
create trigger cga_draft_reply_guard before insert or update of payload on public.portfolio_crm_drafts
 for each row execute function cga_mail_private.guard_reply_reference();
drop trigger if exists cga_schedule_reply_guard on public.portfolio_crm_scheduled_mail;
create trigger cga_schedule_reply_guard before insert or update of payload,status on public.portfolio_crm_scheduled_mail
 for each row execute function cga_mail_private.guard_reply_reference();
create or replace function public.cga_is_retired_inbound(p_provider_id text)
returns boolean language plpgsql stable security invoker set search_path='' as $$
begin
 if current_user<>'service_role' then raise exception 'forbidden';end if;
 if p_provider_id is null or p_provider_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'invalid_provider_id';end if;
 return exists(select 1 from public.portfolio_crm_mail_purge_audit where direction='inbound' and provider_fingerprint=sha256(convert_to(p_provider_id::uuid::text,'UTF8')));
end$$;
revoke all on function public.cga_is_retired_inbound(text) from public,anon,authenticated,service_role;
grant execute on function public.cga_is_retired_inbound(text) to service_role;

create or replace function cga_mail_private.purge_expired_trash(p_limit integer default 100)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r record; inbound_purged integer:=0; outbound_purged integer:=0;
begin
 if current_user<>'postgres' then raise exception 'forbidden';end if;
 if p_limit is null or p_limit<1 or p_limit>500 then raise exception 'invalid_limit';end if;
 perform pg_advisory_xact_lock(120039871,20261127);
 for r in
  select m.id,m.provider_email_id,s.deleted_at,s.deleted_by
  from public.portfolio_crm_inbound m join public.portfolio_crm_inbound_state s on s.message_id=m.id
  where s.deleted_at is not null and s.deleted_at<=clock_timestamp()-interval '7 days'
    and m.received_at<=clock_timestamp()-interval '24 hours'
    and m.lead_id is null and m.outbound_id is null and m.attachment_count=0
    and not exists(select 1 from public.portfolio_crm_inbound_attachments a where a.inbound_id=m.id)
    and not exists(select 1 from public.portfolio_crm_mail o where o.in_reply_to=m.id)
    and not exists(select 1 from public.portfolio_crm_scheduled_mail q where q.status in ('scheduled','dispatching','uncertain') and lower(q.payload->>'in_reply_to')=m.id::text)
    and not exists(select 1 from public.portfolio_crm_drafts d where lower(d.payload->>'reply')=m.id::text)
  order by s.deleted_at,m.id limit p_limit for update of m,s skip locked
 loop
  begin
   insert into public.portfolio_crm_mail_purge_audit(direction,message_id,deleted_at,deleted_by,reason,provider_fingerprint)
   values('inbound',r.id,r.deleted_at,r.deleted_by,'retention_7d',sha256(convert_to(r.provider_email_id::uuid::text,'UTF8'))) on conflict do nothing;
   delete from public.portfolio_crm_inbound where id=r.id;
   inbound_purged:=inbound_purged+1;
  exception when foreign_key_violation then null;end;
 end loop;
 for r in
  select m.id,s.deleted_at,s.deleted_by
  from public.portfolio_crm_mail m join public.portfolio_crm_outbound_state s on s.message_id=m.id
  where s.deleted_at is not null and s.deleted_at<=clock_timestamp()-interval '7 days'
    and m.status in ('accepted','failed')
    and m.created_at<=clock_timestamp()-interval '24 hours'
    and m.context='general' and m.lead_id is null and m.reply_address is null and m.in_reply_to is null
    and s.purged_at is null
    and not exists(select 1 from public.portfolio_crm_inbound i where i.outbound_id=m.id)
    and m.body not like '[CGA-FILES-V1]%'
    and not exists(select 1 from public.portfolio_crm_scheduled_mail q where q.id=m.id and
     (q.payload->>'format'='cga-files-v1' or q.payload->>'body' like '[CGA-FILES-V1]%'))
    -- Multi-recipient snapshots are immutable reservation metadata, not message content.
    -- Preserve them; the purged state closes owner detail access and permanently retires the ID.
  order by s.deleted_at,m.id limit p_limit for update of m,s skip locked
 loop
  begin
   insert into public.portfolio_crm_mail_purge_audit(direction,message_id,deleted_at,deleted_by,reason)
   values('outbound',r.id,r.deleted_at,r.deleted_by,'retention_7d') on conflict do nothing;
   -- Keep canonical reservation, actor, delivery result, timestamps and provider identity.
   -- Only redact the unlinked general message content and remove it from mailbox views.
   update public.portfolio_crm_mail set subject='[Mensaje eliminado]',body='[Contenido eliminado]' where id=r.id;
   update public.portfolio_crm_outbound_state set purged_at=clock_timestamp(),starred_at=null where message_id=r.id;
   delete from public.portfolio_crm_outbound_category_links where outbound_id=r.id;
   delete from public.portfolio_crm_outbound_personal_tags where message_id=r.id;
   outbound_purged:=outbound_purged+1;
  exception when foreign_key_violation then null;end;
 end loop;
 return jsonb_build_object('inbound_purged',inbound_purged,'outbound_purged',outbound_purged);
end$$;
revoke all on function cga_mail_private.purge_expired_trash(integer) from public,anon,authenticated,service_role;


-- CGM-20 candidate. No grants to browser roles, no provider or runtime activation.
-- The primary recipient stays in the existing canonical ledger; extras are immutable.
create table if not exists public.portfolio_crm_mail_reservation_recipients(
 message_id uuid primary key references public.portfolio_crm_mail(id) on delete restrict,
 additional_to text[] not null,
 cc text[] not null,
 bcc text[] not null,
 check(cardinality(additional_to)+cardinality(cc)+cardinality(bcc) between 1 and 9),
 check(array_position(additional_to,null) is null and array_position(cc,null) is null and array_position(bcc,null) is null)
);
alter table public.portfolio_crm_mail_reservation_recipients enable row level security;
revoke all on public.portfolio_crm_mail_reservation_recipients from public,anon,authenticated,service_role;
grant select,insert on public.portfolio_crm_mail_reservation_recipients to service_role;

-- Candidate-only post-retirement address minimization. No new cron or grants.
-- Retain non-address evidence. Explicit holds require documented reason and review date.
alter table public.portfolio_crm_mail_purge_audit
 add column if not exists recipient_minimized_at timestamptz,
 add column if not exists recipient_units smallint check(recipient_units between 1 and 10),
 add column if not exists recipient_hold_reason text check(recipient_hold_reason in ('legal_obligation','dispute','reconciliation','linked_history')),
 add column if not exists recipient_hold_review_at timestamptz;
do $cga_recipient_retention_shape$
begin
 if not exists(select 1 from pg_constraint where conrelid='public.portfolio_crm_mail_purge_audit'::regclass and conname='cga_recipient_minimization_pair') then
  alter table public.portfolio_crm_mail_purge_audit add constraint cga_recipient_minimization_pair check((recipient_minimized_at is null)=(recipient_units is null));
 end if;
 if not exists(select 1 from pg_constraint where conrelid='public.portfolio_crm_mail_purge_audit'::regclass and conname='cga_recipient_hold_pair') then
  alter table public.portfolio_crm_mail_purge_audit add constraint cga_recipient_hold_pair check((recipient_hold_reason is null)=(recipient_hold_review_at is null));
 end if;
end$cga_recipient_retention_shape$;

-- A single append-only decision history for explicit holds on retired reservations
-- and terminal orphan queue rows. No browser/service-role write or execute access.
-- Existing legacy hold columns remain fail-closed; do not discard an old hold.
create table if not exists cga_mail_private.recipient_hold_events(
 event_id bigint generated always as identity primary key,
 message_id uuid not null,
 action text not null check(action in ('hold','release')),
 actor_id uuid not null,
 evidence_id uuid not null,
 recorded_at timestamptz not null,
 reason text check(reason in ('legal_obligation','dispute','reconciliation','linked_history')),
 review_at timestamptz,
 constraint cga_hold_event_shape check(
  (action='hold' and reason is not null and review_at is not null and review_at>recorded_at)
  or (action='release' and reason is null and review_at is null))
);
revoke all on cga_mail_private.recipient_hold_events from public,anon,authenticated,service_role;
create index if not exists cga_hold_event_latest on cga_mail_private.recipient_hold_events(message_id,event_id desc);
create or replace view cga_mail_private.active_recipient_holds as
 select message_id,actor_id,evidence_id,recorded_at,reason,review_at
 from (select distinct on(message_id) * from cga_mail_private.recipient_hold_events order by message_id,event_id desc) e
 where action='hold';
revoke all on cga_mail_private.active_recipient_holds from public,anon,authenticated,service_role;

create or replace function cga_mail_private.record_recipient_hold(
 p_message uuid,p_action text,p_actor uuid,p_evidence uuid,p_reason text,p_review_at timestamptz)
returns void language plpgsql security invoker set search_path='' as $cga_record_hold$
declare stamp timestamptz; active boolean;
begin
 if current_user<>'postgres' then raise exception 'forbidden';end if;
 if p_message is null or p_evidence is null or p_actor is null
 or not exists(select 1 from public.portfolio_cv_admins where user_id=p_actor)
 then raise exception 'invalid_hold_authority';end if;
 perform pg_advisory_xact_lock(120039871,20261127);
 stamp:=clock_timestamp();
 if exists(select 1 from public.portfolio_crm_mail_purge_audit where direction='outbound' and message_id=p_message and recipient_minimized_at is not null)
 or not (
  exists(select 1 from public.portfolio_crm_mail_purge_audit where direction='outbound' and message_id=p_message and recipient_minimized_at is null)
  or exists(select 1 from public.portfolio_crm_scheduled_mail j where j.id=p_message and j.status in ('cancelled','failed') and not exists(select 1 from public.portfolio_crm_mail m where m.id=j.id)))
 then raise exception 'invalid_hold_target';end if;
 select exists(select 1 from cga_mail_private.active_recipient_holds where message_id=p_message) into active;
 if p_action='hold' then
  if p_reason is null or p_reason not in ('legal_obligation','dispute','reconciliation','linked_history') or p_review_at is null or p_review_at<=stamp then raise exception 'invalid_hold_review';end if;
 elsif p_action='release' then
  if not active or p_reason is not null or p_review_at is not null then raise exception 'invalid_hold_release';end if;
 else raise exception 'invalid_hold_action';end if;
 insert into cga_mail_private.recipient_hold_events(message_id,action,actor_id,evidence_id,recorded_at,reason,review_at)
 values(p_message,p_action,p_actor,p_evidence,stamp,p_reason,p_review_at);
end$cga_record_hold$;
revoke all on function cga_mail_private.record_recipient_hold(uuid,text,uuid,uuid,text,timestamptz) from public,anon,authenticated,service_role;

create or replace function cga_mail_private.minimize_retired_recipients(p_limit integer default 100)
returns jsonb language plpgsql security invoker set search_path='' as $cga_minimize$
declare r record; q record; units smallint; changed integer:=0; skipped integer:=0;
 as_of timestamptz:=clock_timestamp(); overdue bigint; review_due bigint;
 queue_changed integer:=0; queue_overdue bigint; queue_missing_finish bigint;
begin
 if current_user<>'postgres' then raise exception 'forbidden';end if;
 if p_limit is null or p_limit<1 or p_limit>500 then raise exception 'invalid_limit';end if;
 if to_regclass('public.portfolio_crm_scheduled_mail') is null then raise exception 'schedule_catalog_missing';end if;
 perform pg_advisory_xact_lock(120039871,20261127);
 for r in
  select m.id,m.actor_id,m.sender,m.status
  from public.portfolio_crm_mail m
  join public.portfolio_crm_outbound_state s on s.message_id=m.id
  join public.portfolio_crm_mail_purge_audit a on a.direction='outbound' and a.message_id=m.id
  where s.purged_at is not null and s.purged_at<=as_of and a.purged_at<=as_of
   and a.recipient_minimized_at is null and a.recipient_hold_reason is null
   and not exists(select 1 from cga_mail_private.active_recipient_holds h where h.message_id=m.id)
   and m.status in ('accepted','failed')
   and m.created_at<=as_of-interval '24 hours' and coalesce(m.accepted_at,m.created_at)<=as_of-interval '24 hours'
   and m.context='general' and m.lead_id is null and m.reply_address is null and m.in_reply_to is null
   and m.subject='[Mensaje eliminado]' and m.body='[Contenido eliminado]'
   and not exists(select 1 from public.portfolio_crm_inbound i where i.outbound_id=m.id)
   and not exists(select 1 from public.portfolio_crm_drafts d where d.payload->>'attempt'=m.id::text)
   and not exists(select 1 from public.portfolio_crm_scheduled_mail j where j.id=m.id
    and (j.actor_id is distinct from m.actor_id or j.status is distinct from m.status or j.finished_at is null or j.finished_at>as_of-interval '24 hours'))
  order by a.purged_at,m.id limit p_limit for update of m,s,a skip locked
 loop
  begin
   select j.id,j.actor_id,j.status,j.finished_at into q
    from public.portfolio_crm_scheduled_mail j where j.id=r.id for update nowait;
   if found then
    if q.actor_id is distinct from r.actor_id or q.status is distinct from r.status or q.finished_at is null or q.finished_at>as_of-interval '24 hours' then
     skipped:=skipped+1;continue;
    end if;
    -- Terminal queue copy: preserve status, times and non-deliverable redacted payload.
    update public.portfolio_crm_scheduled_mail set payload=jsonb_build_object(
     'id',r.id::text,'context','general','sender',r.sender,'recipient','[Destinatario eliminado]',
     'subject','[Mensaje eliminado]','body','[Contenido eliminado]') where id=r.id;
   end if;
   select (1+coalesce((select cardinality(x.additional_to)+cardinality(x.cc)+cardinality(x.bcc)
    from public.portfolio_crm_mail_reservation_recipients x where x.message_id=r.id),0))::smallint into units;
   delete from public.portfolio_crm_mail_reservation_recipients where message_id=r.id;
   update public.portfolio_crm_mail set recipient='[Destinatario eliminado]' where id=r.id;
   update public.portfolio_crm_mail_purge_audit set recipient_minimized_at=as_of,recipient_units=units
    where direction='outbound' and message_id=r.id;
   changed:=changed+1;
  exception when lock_not_available or foreign_key_violation then skipped:=skipped+1;
  end;
 end loop;

 -- Terminal failed/cancelled jobs without a reservation have their own copy of personal data.
 -- A seven-day grace period after finish; keep a permanent outbound UUID tombstone.
 for q in
  select j.id,j.actor_id,j.status,j.finished_at,j.payload
  from public.portfolio_crm_scheduled_mail j
  where j.status in ('cancelled','failed') and j.finished_at<=as_of-interval '7 days'
   and not exists(select 1 from public.portfolio_crm_mail m where m.id=j.id)
   and not exists(select 1 from public.portfolio_crm_mail_purge_audit a where a.direction='outbound' and a.message_id=j.id
     and (a.recipient_minimized_at is not null or a.recipient_hold_reason is not null))
   and not exists(select 1 from public.portfolio_crm_drafts d where d.payload->>'attempt'=j.id::text)
   and not exists(select 1 from cga_mail_private.active_recipient_holds h where h.message_id=j.id)
   and j.payload->>'in_reply_to' is null
   and j.payload->>'format' is distinct from 'cga-files-v1'
   and coalesce(j.payload->>'body','') not like '[CGA-FILES-V1]%'
  order by j.finished_at,j.id limit p_limit for update of j skip locked
 loop
  begin
   if q.payload->>'recipient_contract'='multi-v1' then
    if coalesce(q.payload->>'primary_recipient','')='' or
     jsonb_typeof(q.payload->'additional_to') is distinct from 'array' or
     jsonb_typeof(q.payload->'cc') is distinct from 'array' or
     jsonb_typeof(q.payload->'bcc') is distinct from 'array' then
      skipped:=skipped+1;continue;
    end if;
    units:=1+jsonb_array_length(q.payload->'additional_to')+jsonb_array_length(q.payload->'cc')+jsonb_array_length(q.payload->'bcc');
   elsif q.payload->>'recipient_contract' is null and coalesce(q.payload->>'recipient','')<>'' then
    units:=1;
   else skipped:=skipped+1;continue;
   end if;
   if units not between 1 and 10 then skipped:=skipped+1;continue;end if;
   update public.portfolio_crm_scheduled_mail set payload=jsonb_build_object(
    'id',q.id::text,'context','general','sender',q.payload->>'sender','recipient','[Destinatario eliminado]',
    'subject','[Mensaje eliminado]','body','[Contenido eliminado]') where id=q.id;
   insert into public.portfolio_crm_mail_purge_audit(direction,message_id,deleted_at,deleted_by,reason,recipient_minimized_at,recipient_units)
    values('outbound',q.id,q.finished_at,q.actor_id,'retention_7d',as_of,units)
    on conflict(direction,message_id) do update set recipient_minimized_at=excluded.recipient_minimized_at,recipient_units=excluded.recipient_units;
   queue_changed:=queue_changed+1;
  exception when lock_not_available or foreign_key_violation then skipped:=skipped+1;
  end;
 end loop;
 select count(*) filter(where j.finished_at<=as_of-interval '30 days'),count(*) filter(where j.finished_at is null)
 into queue_overdue,queue_missing_finish
 from public.portfolio_crm_scheduled_mail j
 where j.status in ('cancelled','failed')
 and not exists(select 1 from public.portfolio_crm_mail m where m.id=j.id)
 and not exists(select 1 from public.portfolio_crm_mail_purge_audit a where a.direction='outbound' and a.message_id=j.id and a.recipient_minimized_at is not null);
 -- An overdue hold is escalated, not automatically released.
 select count(*) into overdue from public.portfolio_crm_mail_purge_audit
  where direction='outbound' and recipient_minimized_at is null and purged_at<=as_of-interval '30 days';
 select count(*) into review_due from (
  select message_id from public.portfolio_crm_mail_purge_audit where direction='outbound' and recipient_minimized_at is null and recipient_hold_reason is not null and recipient_hold_review_at<=as_of
  union
  select message_id from cga_mail_private.active_recipient_holds where review_at<=as_of
 ) due;
 return jsonb_build_object('minimized',changed,'skipped_locked_or_changed',skipped,
  'overdue_unminimized',overdue,'holds_review_due',review_due,
  'queue_minimized',queue_changed,'queue_overdue_unminimized',queue_overdue,'queue_missing_finished_at',queue_missing_finish);
end$cga_minimize$;
revoke all on function cga_mail_private.minimize_retired_recipients(integer) from public,anon,authenticated,service_role;

-- Prevent application writes from restoring address copies of retired reservations.
-- Invoker rights are sufficient: postgres and service_role can read the tombstone;
-- application roles receive no new privileges. Updates use row-level serialization.
create or replace function cga_mail_private.guard_retired_recipient_copy()
returns trigger language plpgsql security invoker set search_path='' as $cga_copy_guard$
declare mid uuid;
begin
 if tg_table_name='portfolio_crm_mail_reservation_recipients' then
  mid:=new.message_id;
  perform pg_advisory_xact_lock(120039871,20261127);
  if exists(select 1 from public.portfolio_crm_mail_purge_audit where direction='outbound' and message_id=mid) then
   raise exception 'cga_retired_mail_id' using errcode='P0001';
  end if;
  if exists(select 1 from public.portfolio_crm_recipient_suppressions x join unnest(new.additional_to||new.cc||new.bcc) a on x.address=lower(btrim(a))) then
   raise exception 'cga_recipient_suppressed' using errcode='P0001';
  end if;
 elsif tg_table_name='portfolio_crm_mail' and tg_op='UPDATE' then
  if new.recipient is distinct from old.recipient and exists(select 1 from public.portfolio_crm_mail_purge_audit
   where direction='outbound' and message_id=old.id and recipient_minimized_at is not null) then
   raise exception 'cga_retired_mail_id' using errcode='P0001';
  end if;
 elsif tg_table_name='portfolio_crm_scheduled_mail' then
  if tg_op='INSERT' then
   perform pg_advisory_xact_lock(120039871,20261127);
   if exists(select 1 from public.portfolio_crm_mail_purge_audit where direction='outbound' and message_id=new.id) then
    raise exception 'cga_retired_mail_id' using errcode='P0001';
   end if;
  elsif new.id is distinct from old.id then raise exception 'cga_immutable_queue_id' using errcode='P0001';
  elsif (new.payload is distinct from old.payload or new.status is distinct from old.status) and exists(select 1 from public.portfolio_crm_mail_purge_audit
   where direction='outbound' and message_id=old.id and recipient_minimized_at is not null) then
   raise exception 'cga_retired_mail_id' using errcode='P0001';
  end if;
 end if;
 return new;
end$cga_copy_guard$;
revoke all on function cga_mail_private.guard_retired_recipient_copy() from public,anon,authenticated,service_role;
drop trigger if exists cga_retired_recipient_snapshot_guard on public.portfolio_crm_mail_reservation_recipients;
create trigger cga_retired_recipient_snapshot_guard before insert on public.portfolio_crm_mail_reservation_recipients
 for each row execute function cga_mail_private.guard_retired_recipient_copy();
drop trigger if exists cga_retired_recipient_primary_guard on public.portfolio_crm_mail;
create trigger cga_retired_recipient_primary_guard before update of recipient on public.portfolio_crm_mail
 for each row execute function cga_mail_private.guard_retired_recipient_copy();
do $cga_schedule_copy_guard$
begin
 if to_regclass('public.portfolio_crm_scheduled_mail') is null then raise exception 'schedule_catalog_missing';end if;
 drop trigger if exists cga_retired_recipient_queue_guard on public.portfolio_crm_scheduled_mail;
 create trigger cga_retired_recipient_queue_guard before insert or update of payload,status,id on public.portfolio_crm_scheduled_mail
  for each row execute function cga_mail_private.guard_retired_recipient_copy();
end$cga_schedule_copy_guard$;

-- Charge historical one-recipient rows as one; charge new reservations per
-- recipient, under the same transaction lock as all legacy reservation overloads.
create or replace function public.cga_mail_recipient_units_24h()
returns bigint language sql volatile security invoker set search_path='' as $$
 select coalesce(sum(1+coalesce(cardinality(r.additional_to)+cardinality(r.cc)+cardinality(r.bcc),0)),0)::bigint
 from public.portfolio_crm_mail m left join public.portfolio_crm_mail_reservation_recipients r on r.message_id=m.id
 where m.created_at>clock_timestamp()-interval '24 hours'
$$;
revoke all on function public.cga_mail_recipient_units_24h() from public,anon,authenticated,service_role;
grant execute on function public.cga_mail_recipient_units_24h() to service_role;

-- Older reservation callers must not bypass the weighted quota or retry an
-- address that occurred only as a hidden/copy recipient in an earlier message.
create index if not exists cga_mail_unsettled_recipient_idx on public.portfolio_crm_mail((lower(btrim(recipient)))) where status in ('pending','uncertain');
create or replace function cga_mail_private.guard_recipient_insert()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(120039871,20261127);
 if exists(select 1 from public.portfolio_crm_recipient_suppressions x where x.address=lower(btrim(new.recipient))) then
  raise exception 'cga_recipient_suppressed' using errcode='P0001';
 end if;
 if new.created_at>clock_timestamp()-interval '24 hours' and public.cga_mail_recipient_units_24h()>=90 then
  raise exception 'cga_recipient_limit' using errcode='P0001';
 end if;
 -- The quota window is not a reconciliation deadline.
 if exists(select 1 from public.portfolio_crm_mail m
   where lower(btrim(m.recipient))=lower(btrim(new.recipient)) and m.status in ('pending','uncertain'))
 or exists(select 1 from public.portfolio_crm_mail m join public.portfolio_crm_mail_reservation_recipients r on r.message_id=m.id
   where lower(btrim(new.recipient))=any(r.additional_to||r.cc||r.bcc) and m.status in ('pending','uncertain')) then
  raise exception 'cga_recipient_uncertain' using errcode='P0001';
 end if;
 if exists(select 1 from public.portfolio_crm_mail m join public.portfolio_crm_mail_reservation_recipients r on r.message_id=m.id
   where lower(btrim(new.recipient))=any(r.additional_to||r.cc||r.bcc) and m.status='accepted' and m.sender=new.sender and m.subject=new.subject and m.body=new.body and m.created_at>clock_timestamp()-interval '10 minutes') then
  raise exception 'cga_recipient_duplicate' using errcode='P0001';
 end if;
 return new;
end$$;
revoke all on function cga_mail_private.guard_recipient_insert() from public,anon,authenticated,service_role;
drop trigger if exists cga_mail_recipient_guard on public.portfolio_crm_mail;
create trigger cga_mail_recipient_guard before insert on public.portfolio_crm_mail for each row execute function cga_mail_private.guard_recipient_insert();

create or replace function public.cga_reserve_mail_recipients(
 p_id uuid,p_actor uuid,p_recipient text,p_lead uuid,p_subject text,p_body text,p_context text,p_reply uuid,p_sender text,
 p_categories text[],p_additional_to text[],p_cc text[],p_bcc text[]
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare prior public.portfolio_crm_mail%rowtype; snapshot public.portfolio_crm_mail_reservation_recipients%rowtype;
 primary_address text; extras text[]; all_addresses text[]; addrs_to text[]; addrs_cc text[]; addrs_bcc text[]; result jsonb; existing boolean;
begin
 if current_user<>'service_role' then raise exception 'forbidden';end if;
 if not exists(select 1 from public.portfolio_cv_admins where user_id=p_actor) then return jsonb_build_object('status','forbidden');end if;
 if p_context is null or p_context not in ('general','followup','rejection') or (p_context='general' and p_lead is not null) or (p_context<>'general' and p_lead is null) then return jsonb_build_object('status','invalid');end if;
 if p_additional_to is null or p_cc is null or p_bcc is null or coalesce(array_ndims(p_additional_to),1)<>1 or coalesce(array_ndims(p_cc),1)<>1 or coalesce(array_ndims(p_bcc),1)<>1 then return jsonb_build_object('status','invalid_recipients');end if;
 if cardinality(p_additional_to)+cardinality(p_cc)+cardinality(p_bcc)>9 then return jsonb_build_object('status','invalid_recipients');end if;
 if exists(select 1 from unnest(p_additional_to||p_cc||p_bcc) a where a is null or length(btrim(a))>254 or btrim(a)!~'^[^[:space:]@,;<>[:cntrl:]]+@[^[:space:]@,;<>[:cntrl:]]+[.][^[:space:]@,;<>[:cntrl:]]+$') then return jsonb_build_object('status','invalid_recipients');end if;
 select coalesce(array_agg(lower(btrim(a)) order by lower(btrim(a)) collate "C"),'{}'::text[]) into addrs_to from unnest(p_additional_to) a;
 select coalesce(array_agg(lower(btrim(a)) order by lower(btrim(a)) collate "C"),'{}'::text[]) into addrs_cc from unnest(p_cc) a;
 select coalesce(array_agg(lower(btrim(a)) order by lower(btrim(a)) collate "C"),'{}'::text[]) into addrs_bcc from unnest(p_bcc) a;
 extras:=addrs_to||addrs_cc||addrs_bcc;
 if p_context<>'general' and cardinality(extras)>0 and p_recipient is null then return jsonb_build_object('status','invalid_recipients');end if;
 if cardinality(extras)<>(select count(distinct a) from unnest(extras) a) then return jsonb_build_object('status','invalid_recipients');end if;
 perform pg_advisory_xact_lock(120039871,20261127);
 select * into prior from public.portfolio_crm_mail where id=p_id;
 existing:=found;
 if p_context='general' then primary_address:=lower(btrim(p_recipient));
 elsif existing then primary_address:=lower(btrim(prior.recipient));
 else
  select lower(btrim(email)) into primary_address from public.portfolio_cv_leads where id=p_lead for share;
  if not found then return jsonb_build_object('status','unavailable');end if;
 end if;
 if primary_address is null or length(primary_address)>254 or primary_address!~'^[^[:space:]@,;<>[:cntrl:]]+@[^[:space:]@,;<>[:cntrl:]]+[.][^[:space:]@,;<>[:cntrl:]]+$' or primary_address=any(extras) then return jsonb_build_object('status','invalid_recipients');end if;
 if p_context<>'general' and p_recipient is not null and primary_address is distinct from lower(btrim(p_recipient)) then return jsonb_build_object('status','recipient_changed');end if;
 if existing then
  select * into snapshot from public.portfolio_crm_mail_reservation_recipients where message_id=p_id;
  if found then
   if snapshot.additional_to is distinct from addrs_to or snapshot.cc is distinct from addrs_cc or snapshot.bcc is distinct from addrs_bcc then return jsonb_build_object('status','conflict');end if;
  elsif cardinality(extras)>0 then return jsonb_build_object('status','conflict');end if;
 else
  -- The approved independent Mail general contract is not a recruitment workflow.
  -- Labor decision/contact preference applies only to explicit followup/rejection.
  -- This is not a general consent registry or permission to activate CGM-20.
  -- No new associations: only the primary lead is linked by the legacy RPC.
  if p_context<>'general' and exists(select 1 from public.portfolio_cv_leads where lower(btrim(email))=any(extras) and contact_preference='empresa_contacta' and contact_override_at is null) then return jsonb_build_object('status','contact_blocked');end if;
  if p_context<>'general' and exists(select 1 from public.portfolio_cv_leads where lower(btrim(email))=any(extras) and coalesce(decision_status,'pendiente') not in ('avanzar','rechazada')) then return jsonb_build_object('status','decision_changed');end if;
  if exists(select 1 from public.portfolio_crm_recipient_suppressions x where x.address=any(array[primary_address]||extras)) then return jsonb_build_object('status','contact_blocked');end if;
  if public.cga_mail_recipient_units_24h()+1+cardinality(extras)>90 then return jsonb_build_object('status','limit');end if;
  all_addresses:=array[primary_address]||extras;
  if exists(select 1 from public.portfolio_crm_mail m left join public.portfolio_crm_mail_reservation_recipients r on r.message_id=m.id
   where (lower(btrim(m.recipient))=any(all_addresses) or all_addresses&&(coalesce(r.additional_to,'{}')||coalesce(r.cc,'{}')||coalesce(r.bcc,'{}')))
   and m.status in ('pending','uncertain')) then return jsonb_build_object('status','uncertain_previous');end if;
  if exists(select 1 from public.portfolio_crm_mail m left join public.portfolio_crm_mail_reservation_recipients r on r.message_id=m.id
   where (lower(btrim(m.recipient))=any(all_addresses) or all_addresses&&(coalesce(r.additional_to,'{}')||coalesce(r.cc,'{}')||coalesce(r.bcc,'{}')))
   and m.status='accepted' and m.sender=p_sender and m.subject=p_subject and m.body=p_body and m.created_at>clock_timestamp()-interval '10 minutes') then return jsonb_build_object('status','duplicate');end if;
 end if;
 if p_context='general' then
  result:=public.reserve_portfolio_crm_general_mail(p_id,p_actor,primary_address,p_subject,p_body,p_reply,p_sender,p_categories);
 else
  result:=public.reserve_portfolio_crm_mail(p_id,p_lead,p_actor,p_subject,p_body,p_context,p_sender,p_reply,p_categories);
 end if;
 if result->>'status'='reserved' then
  if lower(btrim(result->>'recipient')) is distinct from primary_address then raise exception 'recipient_reservation_mismatch';end if;
  if cardinality(extras)>0 then
   insert into public.portfolio_crm_mail_reservation_recipients(message_id,additional_to,cc,bcc) values(p_id,addrs_to,addrs_cc,addrs_bcc);
  end if;
  return result||jsonb_build_object('additional_to',addrs_to,'cc',addrs_cc,'bcc',addrs_bcc);
 end if;
 return result;
end$$;
revoke all on function public.cga_reserve_mail_recipients(uuid,uuid,text,uuid,text,text,text,uuid,text,text[],text[],text[],text[]) from public,anon,authenticated,service_role;
grant execute on function public.cga_reserve_mail_recipients(uuid,uuid,text,uuid,text,text,text,uuid,text,text[],text[],text[],text[]) to service_role;


-- Owner-only recipient detail. The general mailbox list never exposes BCC.
create or replace function cga_mail_private.read_outbound_recipients(p_message_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or not exists(select 1 from public.portfolio_cv_admins a where a.user_id=auth.uid() and lower(a.approved_email)=lower(auth.jwt()->>'email')) then
  return null;
 end if;
 select jsonb_build_object('recipient',m.recipient,'additional_to',coalesce(r.additional_to,'{}'::text[]),'cc',coalesce(r.cc,'{}'::text[]),'bcc',coalesce(r.bcc,'{}'::text[])) into result
 from public.portfolio_crm_mail m
 left join public.portfolio_crm_mail_reservation_recipients r on r.message_id=m.id
 left join public.portfolio_crm_outbound_state s on s.message_id=m.id
 where m.id=p_message_id and m.actor_id=auth.uid() and s.purged_at is null;
 return result;
end$$;
revoke all on function cga_mail_private.read_outbound_recipients(uuid) from public,anon,authenticated,service_role;
grant execute on function cga_mail_private.read_outbound_recipients(uuid) to authenticated;
create or replace function public.cga_outbound_recipients(p_message_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select cga_mail_private.read_outbound_recipients(p_message_id)
$$;
revoke all on function public.cga_outbound_recipients(uuid) from public,anon,authenticated,service_role;
grant execute on function public.cga_outbound_recipients(uuid) to authenticated;

-- V2 drafts are deliberately unreadable by old client validators, preventing
-- a rollback/cached client from silently dropping extra recipients.
alter table public.portfolio_crm_drafts drop constraint portfolio_crm_drafts_payload_check;
alter table public.portfolio_crm_drafts add constraint portfolio_crm_drafts_payload_check check (
 jsonb_typeof(payload)='object' and octet_length(payload::text)<=24000
 and payload ?& array['v','sender','to','subject','source','rich','signature','reply','attempt']
 and ((payload->'v'='1'::jsonb and not (payload ? 'recipient_fields')) or
 (payload->'v'='2'::jsonb and payload ? 'recipient_fields' and jsonb_typeof(payload->'recipient_fields')='object'
  and (payload->'recipient_fields') ?& array['additional_to','cc','bcc']
  and (payload->'recipient_fields')-array['additional_to','cc','bcc']='{}'::jsonb
  and jsonb_typeof(payload->'recipient_fields'->'additional_to')='string'
  and jsonb_typeof(payload->'recipient_fields'->'cc')='string'
  and jsonb_typeof(payload->'recipient_fields'->'bcc')='string'
  and length((payload->'recipient_fields'->>'additional_to')||(payload->'recipient_fields'->>'cc')||(payload->'recipient_fields'->>'bcc'))<=2540
  and length(btrim((payload->'recipient_fields'->>'additional_to')||(payload->'recipient_fields'->>'cc')||(payload->'recipient_fields'->>'bcc')))>0))
 and jsonb_typeof(payload->'sender')='string' and payload->>'sender'=any(array['','hola@christianarleo.com','correo@christianarleo.com'])
 and jsonb_typeof(payload->'to')='string' and length(payload->>'to')<=254
 and jsonb_typeof(payload->'subject')='string' and length(payload->>'subject')<=180
 and jsonb_typeof(payload->'source')='string' and length(payload->>'source')<=5000
 and jsonb_typeof(payload->'rich')='boolean'
 and jsonb_typeof(payload->'signature')='string' and length(payload->>'signature')<=64
 and (payload->'reply'='null'::jsonb or (jsonb_typeof(payload->'reply')='string' and payload->>'reply'~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'))
 and (payload->'attempt'='null'::jsonb or (jsonb_typeof(payload->'attempt')='string' and payload->>'attempt'~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'))
);

-- Purge activation deliberately separated from schema review. No cron installed by I00 candidate.


-- Read-only conversation graph. Never infer a relationship from subject,
-- sender, lead, recipient, or similar text. RLS applies to both directions.
create or replace function public.cga_mailbox_thread(
 p_direction text,p_message_id uuid,p_limit integer default 50
) returns jsonb language plpgsql stable security invoker set search_path='' as $cga_thread$
declare result jsonb;
begin
 if (select auth.uid()) is null or not exists(
  select 1 from public.portfolio_cv_admins a
  where a.user_id=(select auth.uid())
    and lower(a.approved_email)=lower((select auth.jwt()->>'email'))
 ) then raise exception 'forbidden';end if;
 if p_direction is null or p_direction not in ('inbound','outbound') or p_message_id is null
  or p_limit is null or p_limit<1 or p_limit>100 then raise exception 'invalid_thread';end if;
 with recursive visible as materialized (
  select 'inbound'::text as direction,m.id,m.outbound_id as parent_id,
   m.received_at as created_at,m.sender,m.subject,left(m.body,500) as preview
  from public.portfolio_crm_inbound m join public.portfolio_crm_inbound_state s on s.message_id=m.id
  where s.deleted_at is null
  union all
  select 'outbound'::text,m.id,m.in_reply_to,m.created_at,m.sender,m.subject,left(m.body,500)
  from public.portfolio_crm_mail m join public.portfolio_crm_outbound_state s on s.message_id=m.id
  where s.deleted_at is null and s.purged_at is null and m.status='accepted'
 ), edges as materialized (
  select * from cga_mail_private.mail_thread_edges()
 ), connected(direction,id) as (
  select v.direction,v.id from visible v where v.direction=p_direction and v.id=p_message_id
  union
  select e.dst_direction,e.dst_id from connected c join edges e on e.src_direction=c.direction and e.src_id=c.id
 ), related as (
  select v.direction,v.id as message_id,v.created_at,v.sender,v.subject,v.preview
  from connected c join visible v on v.direction=c.direction and v.id=c.id
  where (v.direction,v.id)<>(p_direction,p_message_id)
 )
 select jsonb_build_object(
  'found',exists(select 1 from connected),
  'total',(select count(*) from related),
  'items',coalesce((select jsonb_agg(to_jsonb(page) order by page.created_at desc,page.direction,page.message_id)
    from (select * from related order by created_at desc,direction,message_id limit p_limit) page),'[]'::jsonb)
 ) into result;
 if not (result->>'found')::boolean then raise exception 'thread_not_found';end if;
 return result-'found';
end$cga_thread$;
revoke all on function public.cga_mailbox_thread(text,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.cga_mailbox_thread(text,uuid,integer) to authenticated;


-- Preferences are UI-only, never part of message, delivery or retention policy.
create table if not exists public.portfolio_crm_mailbox_preferences(
 user_id uuid primary key,
 page_size integer not null default 30 check(page_size in (20,30,50)),
 grouped boolean not null default false,
 shortcuts_enabled boolean not null default false
);
alter table public.portfolio_crm_mailbox_preferences enable row level security;
revoke all on public.portfolio_crm_mailbox_preferences from public,anon,authenticated,service_role;
grant select,insert,update on public.portfolio_crm_mailbox_preferences to authenticated;
do $cga_prefs_policy$
begin
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='portfolio_crm_mailbox_preferences' and policyname='Approved owner manages mailbox preferences') then
  create policy "Approved owner manages mailbox preferences" on public.portfolio_crm_mailbox_preferences for all to authenticated
  using(user_id=(select auth.uid()) and exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email'))))
  with check(user_id=(select auth.uid()) and exists(select 1 from public.portfolio_cv_admins a where a.user_id=(select auth.uid()) and lower(a.approved_email)=lower((select auth.jwt()->>'email'))));
 end if;
end$cga_prefs_policy$;
create or replace function public.cga_mailbox_get_preferences()
returns jsonb language plpgsql stable security invoker set search_path='' as $cga_prefs_get$
declare actor uuid:=(select auth.uid()); result jsonb;
begin
 if actor is null or not exists(select 1 from public.portfolio_cv_admins a where a.user_id=actor and lower(a.approved_email)=lower((select auth.jwt()->>'email'))) then raise exception 'forbidden';end if;
 select jsonb_build_object('page_size',p.page_size,'grouped',p.grouped,'shortcuts_enabled',p.shortcuts_enabled) into result from public.portfolio_crm_mailbox_preferences p where p.user_id=actor;
 return coalesce(result,jsonb_build_object('page_size',30,'grouped',false,'shortcuts_enabled',false));
end$cga_prefs_get$;
revoke all on function public.cga_mailbox_get_preferences() from public,anon,authenticated,service_role;
grant execute on function public.cga_mailbox_get_preferences() to authenticated;
create or replace function public.cga_mailbox_save_preferences(p_page_size integer,p_grouped boolean,p_shortcuts_enabled boolean)
returns jsonb language plpgsql security invoker set search_path='' as $cga_prefs_save$
declare actor uuid:=(select auth.uid());
begin
 if actor is null or not exists(select 1 from public.portfolio_cv_admins a where a.user_id=actor and lower(a.approved_email)=lower((select auth.jwt()->>'email'))) then raise exception 'forbidden';end if;
 if p_page_size is null or p_page_size not in (20,30,50) or p_grouped is null or p_shortcuts_enabled is null then raise exception 'invalid_preferences';end if;
 insert into public.portfolio_crm_mailbox_preferences(user_id,page_size,grouped,shortcuts_enabled) values(actor,p_page_size,p_grouped,p_shortcuts_enabled)
 on conflict(user_id) do update set page_size=excluded.page_size,grouped=excluded.grouped,shortcuts_enabled=excluded.shortcuts_enabled;
 return public.cga_mailbox_get_preferences();
end$cga_prefs_save$;
revoke all on function public.cga_mailbox_save_preferences(integer,boolean,boolean) from public,anon,authenticated,service_role;
grant execute on function public.cga_mailbox_save_preferences(integer,boolean,boolean) to authenticated;

commit;
