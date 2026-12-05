-- ONLY after production Worker, Edge, Mail and library lifecycle acceptance.
begin;
do $$begin
 if exists(select 1 from cron.job where jobname='cga-document-expiry') then raise exception 'Cleanup schedule already exists';end if;
 if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='cga_document_private' and p.proname='dispatch_expired_cleanup') then raise exception 'Lifecycle migration missing';end if;
end$$;
select cron.schedule('cga-document-expiry','*/5 * * * *',$$select cga_document_private.dispatch_expired_cleanup()$$);
commit;
