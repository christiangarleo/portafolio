-- Applied after scheduler migration and worker v3 deployment. Public anon JWT configured separately in Vault (no key in source).
select cron.schedule('cga-mail-scanner-conditional','*/5 * * * *',$job$select cga_mail_internal.dispatch_scanner();$job$);
-- Explicit pilot arming only after verification; not a general real-mail enable.
