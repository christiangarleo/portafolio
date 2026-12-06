create role anon;create role authenticated;create role service_role bypassrls;
create table public.portfolio_cv_admins(user_id uuid primary key);create table public.portfolio_crm_mail(id uuid primary key,status text not null);
grant select on public.portfolio_cv_admins,public.portfolio_crm_mail to service_role;
create schema net;create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds integer) returns bigint language sql as $$select 1::bigint$$;
insert into public.portfolio_cv_admins values('00000000-0000-4000-8000-000000000001');
