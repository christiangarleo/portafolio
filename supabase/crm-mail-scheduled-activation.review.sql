-- REVIEW ONLY. Activate after verified deployment, permission and isolated QA gates.
begin;
do $$begin
 if exists(select 1 from cron.job where jobname='cga-crm-scheduled-mail') then raise exception 'Schedule already exists';end if;
 if not exists(select 1 from public.portfolio_crm_schedule_control where id=true and enabled=false) then raise exception 'Missing disabled control';end if;
end$$;
select cron.schedule('cga-crm-scheduled-mail','* * * * *',$$select cga_mail_schedule_private.dispatch()$$);
update public.portfolio_crm_schedule_control set enabled=true where id=true;
commit;
-- Rollback: disable control and unschedule the job, preserve queue rows.
