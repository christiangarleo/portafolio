-- REVIEW ONLY: apply AFTER share schema and gateway deployment, before enabling production.
-- Dedicated machine token, generated inside PostgreSQL; no manual secret or service key.
-- Never print the token or the contents of vault.decrypted_secrets.
create table public.cga_mail_share_cleanup_control (
 id boolean primary key default true check(id),
 enabled boolean not null default false,
 token_hash text not null check(token_hash ~ '^[a-f0-9]{64}$')
);
alter table public.cga_mail_share_cleanup_control enable row level security;
revoke all on table public.cga_mail_share_cleanup_control from public,anon,authenticated,service_role;
grant select on table public.cga_mail_share_cleanup_control to service_role;
do $setup$
declare v_token text;
begin
 if exists(select 1 from vault.secrets where name='cga_mail_share_cleanup_token') then raise exception 'cleanup token already exists';end if;
 if exists(select 1 from cron.job where jobname='cga-mail-share-cleanup') then raise exception 'cleanup job already exists';end if;
 v_token:=encode(extensions.gen_random_bytes(32),'hex');
 perform vault.create_secret(v_token,'cga_mail_share_cleanup_token','Scoped outbound share cleanup only',null);
 insert into public.cga_mail_share_cleanup_control(id,token_hash) values(true,encode(extensions.digest(v_token,'sha256'),'hex'));
end
$setup$;
-- No HTTP request when there is no eligible copy. Run daily at 05:00 UTC.
select cron.schedule('cga-mail-share-cleanup','0 5 * * *',$job$
 select net.http_post(
  url:='https://gprhevdotoykofrxbufv.supabase.co/functions/v1/portfolio-crm-share?action=cleanup',
  body:='{}'::jsonb,params:='{}'::jsonb,
  headers:=jsonb_build_object('Content-Type','application/json','apikey','sb_publishable_vTBBhrnC-kevNf9AJeZiyw_zGG4AB_I','x-cga-cleanup-token',s.decrypted_secret),
  timeout_milliseconds:=30000
 ) from vault.decrypted_secrets s
 where s.name='cga_mail_share_cleanup_token'
 and exists(select 1 from public.cga_mail_outbound_shares where slot is not null and
  (status='revoked' or expires_at<=now() or (status='pending' and created_at<=now()-interval '1 hour')));
$job$);
-- Rollback schedule only: select cron.unschedule('cga-mail-share-cleanup');
-- Keep historical rows and private files; authorized admin cleanup remains available.
