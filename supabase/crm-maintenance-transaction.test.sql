-- Transaction-only synthetic request and mail; caller MUST roll back this savepoint.
do $$begin
 if (select count(*) from public.portfolio_cv_admins)<>1 then raise exception 'Unexpected admin inventory';end if;
 if exists(select 1 from public.portfolio_cv_leads where id in ('d64f3700-3773-4a0d-8d3d-468bc911a001','d64f3700-3773-4a0d-8d3d-468bc911a002')) or exists(select 1 from public.portfolio_crm_mail where id='d64f3700-3773-4a0d-8d3d-468bc911a003') then raise exception 'Fixture collision';end if;
 if exists(select 1 from public.portfolio_crm_files where library_expires_at<=clock_timestamp()) then raise exception 'Unexpected expired file: no network in test';end if;
 if has_function_privilege('anon','public.cga_delete_request(uuid,text)','EXECUTE') or has_function_privilege('anon','public.cga_request_expired_cleanup()','EXECUTE') then raise exception 'Anonymous execution';end if;
end$$;
insert into public.portfolio_cv_leads(id,kind,company_name,contact_name,email,ruc)
values ('d64f3700-3773-4a0d-8d3d-468bc911a001','solicitud_cv','Synthetic QA one','Synthetic','qa@example.invalid','QA-ONE'),('d64f3700-3773-4a0d-8d3d-468bc911a002','solicitud_cv','Synthetic QA two','Synthetic','qa@example.invalid','QA-TWO');
insert into public.portfolio_cv_lead_activities(lead_id,actor_user_id,event_type,details) select 'd64f3700-3773-4a0d-8d3d-468bc911a001',user_id,'qa_fixture','{}' from public.portfolio_cv_admins;
insert into public.portfolio_crm_mail(id,actor_id,recipient,sender,subject,body,context,status,lead_id)
select 'd64f3700-3773-4a0d-8d3d-468bc911a003',user_id,'qa@example.invalid','hola@christianarleo.com','Synthetic QA','Fixture only','followup','pending','d64f3700-3773-4a0d-8d3d-468bc911a001' from public.portfolio_cv_admins;
select set_config('request.jwt.claim.sub','',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000099","email":"unauthorized@example.invalid","role":"authenticated"}',true);
set local role authenticated;
do $$begin
 begin perform public.cga_delete_request('d64f3700-3773-4a0d-8d3d-468bc911a001','ELIMINAR');raise exception 'Unauthorized delete';exception when insufficient_privilege then null;end;
 begin perform public.cga_request_expired_cleanup();raise exception 'Unauthorized cleanup';exception when insufficient_privilege then null;end;
end$$;
reset role;
do $$begin perform set_config('request.jwt.claims',(select jsonb_build_object('sub',user_id,'email',approved_email,'role','authenticated')::text from public.portfolio_cv_admins),true);end$$;
set local role authenticated;
do $$begin
 begin perform public.cga_delete_request('d64f3700-3773-4a0d-8d3d-468bc911a001','NO');raise exception 'Missing confirmation accepted';exception when invalid_parameter_value then null;end;
 begin perform public.cga_delete_request('d64f3700-3773-4a0d-8d3d-468bc911a001','ELIMINAR');raise exception 'Pending mail ignored';exception when object_not_in_prerequisite_state then null;end;
 if public.cga_request_expired_cleanup()<>'no_expired' then raise exception 'Unexpected dispatcher execution';end if;
end$$;
reset role;
update public.portfolio_crm_mail set status='failed' where id='d64f3700-3773-4a0d-8d3d-468bc911a003';
set local role authenticated;
do $$begin
 if not public.cga_delete_request('d64f3700-3773-4a0d-8d3d-468bc911a001','ELIMINAR') then raise exception 'Delete failed';end if;
 if public.cga_delete_request('d64f3700-3773-4a0d-8d3d-468bc911a001','ELIMINAR') then raise exception 'Missing row returned success';end if;
end$$;
reset role;
do $$begin
 if exists(select 1 from public.portfolio_cv_leads where id='d64f3700-3773-4a0d-8d3d-468bc911a001') or exists(select 1 from public.portfolio_cv_lead_activities where lead_id='d64f3700-3773-4a0d-8d3d-468bc911a001') then raise exception 'Selected request not removed';end if;
 if not exists(select 1 from public.portfolio_cv_leads where id='d64f3700-3773-4a0d-8d3d-468bc911a002') or not exists(select 1 from public.portfolio_crm_mail where id='d64f3700-3773-4a0d-8d3d-468bc911a003' and lead_id is null and body='Fixture only') then raise exception 'Unrelated request or mail lost';end if;
end$$;
select 'PASS maintenance: explicit deletion, authorization, pending mail, retained mail, isolated request, cleanup no-op' as result;
