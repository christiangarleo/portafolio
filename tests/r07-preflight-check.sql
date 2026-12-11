\set ON_ERROR_STOP on
do $$begin
 if (select count(*) from public.portfolio_crm_inbound_state)<>1 or (select count(*) from public.portfolio_crm_outbound_state)<>1 then raise exception 'backfill failed';end if;
 if exists(select 1 from public.portfolio_crm_inbound_category_links) or exists(select 1 from public.portfolio_crm_outbound_category_links) then raise exception 'legacy classification fabricated';end if;
 if has_table_privilege('authenticated','public.portfolio_crm_mail_reservation_recipients','SELECT') then raise exception 'private snapshot exposed';end if;
 if exists(select 1 from cron.job where jobname='cga-crm-mail-trash-purge') then raise exception 'purge activated';end if;
end$$;
-- Existing approved behavior: independent general Mail is not constrained by
-- labor-specific contact preferences; explicit Solicitudes remains constrained.
insert into public.portfolio_cv_leads(id,kind,company_name,contact_name,email,contact_preference,decision_status)
values('50000000-0000-4000-8000-000000000001','solicitud_cv','Synthetic company','Synthetic contact','labor@example.invalid','empresa_contacta','pendiente');
set role service_role;
do $$
declare r jsonb;
begin
 r:=public.reserve_portfolio_crm_general_mail('30000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','legacy@example.invalid','Legacy contract','Synthetic',null,'hola@christianarleo.com');
 if r->>'status'<>'reserved' then raise exception 'legacy reservation failed: %',r;end if;
 r:=public.reserve_portfolio_crm_general_mail('30000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','legacy@example.invalid','Legacy contract','Synthetic',null,'hola@christianarleo.com');
 if r->>'status'<>'pending' then raise exception 'legacy replay failed: %',r;end if;
 r:=public.reserve_portfolio_crm_general_mail('30000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001','labor@example.invalid','General independent','Synthetic',null,'hola@christianarleo.com',array['general']);
 if r->>'status'<>'reserved' then raise exception 'approved independent general behavior changed: %',r;end if;
 r:=public.reserve_portfolio_crm_mail('30000000-0000-4000-8000-000000000004','50000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','Labor flow','Synthetic','followup','hola@christianarleo.com',null,array['general']);
 if r->>'status'<>'contact_blocked' then raise exception 'labor-specific consent bypass: %',r;end if;
end$$;
reset role;
select 'R07 preliminary catalog contract passed';
