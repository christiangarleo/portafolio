-- Reviewed maintenance capability. No existing request/file is deleted by this migration.
begin;
create function cga_document_private.delete_request(p_lead uuid,p_confirm text) returns boolean
language plpgsql security definer set search_path='' as $$
declare actor uuid; target public.portfolio_cv_leads%rowtype;
begin
 actor:=cga_document_private.require_admin();
 if p_confirm is distinct from 'ELIMINAR' or p_lead is null then raise exception 'Confirmation required' using errcode='22023';end if;
 select * into target from public.portfolio_cv_leads where id=p_lead for update;
 if not found then return false;end if;
 perform 1 from public.portfolio_crm_mail where lead_id=p_lead for update;
 if exists(select 1 from public.portfolio_crm_mail where lead_id=p_lead and status in ('pending','uncertain')) then raise exception 'Resolve pending mail before deletion' using errcode='55000';end if;
 if exists(select 1 from public.portfolio_cv_documents d left join public.portfolio_crm_files f on f.id=d.library_file_id where d.lead_id=p_lead and f.user_id is distinct from actor) then raise exception 'Assignment ownership unavailable' using errcode='42501';end if;
 -- Explicit destructive scope: only the selected request and its assignment/publication metadata.
 -- Mail/inbound remain in their independent ledgers (FK SET NULL); history cascades.
 -- No original document or independent Share reference is deleted.
 update public.portfolio_cv_leads set cv_document_id=null where id=p_lead;
 delete from public.portfolio_cv_documents where lead_id=p_lead;
 delete from public.portfolio_cv_leads where id=p_lead;
 return found;
end $$;
revoke all on function cga_document_private.delete_request(uuid,text) from public,anon,authenticated,service_role;
grant execute on function cga_document_private.delete_request(uuid,text) to authenticated;
create function public.cga_delete_request(p_lead uuid,p_confirm text) returns boolean
language sql security invoker set search_path='' as $$select cga_document_private.delete_request(p_lead,p_confirm)$$;
revoke all on function public.cga_delete_request(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.cga_delete_request(uuid,text) to authenticated;

create function cga_document_private.request_expired_cleanup() returns text
language plpgsql security definer set search_path='' as $$
declare actor uuid;
begin
 actor:=cga_document_private.require_admin();
 if not exists(select 1 from public.portfolio_crm_files f where f.user_id=actor and f.library_expires_at<=clock_timestamp()) then return 'no_expired';end if;
 if not pg_try_advisory_xact_lock(730125,1) then return 'in_progress';end if;
 if exists(select 1 from cga_document_private.cleanup_nonce where expires_at>clock_timestamp()) then return 'in_progress';end if;
 if not exists(select 1 from public.portfolio_crm_files f left join cga_document_private.file_cleanup t on t.file_id=f.id where f.user_id=actor and f.library_expires_at<=clock_timestamp() and (t.file_id is null or (t.completed_at is null and t.lease_until<=clock_timestamp()))) then return 'in_progress';end if;
 perform cga_document_private.dispatch_expired_cleanup();
 return 'queued';
end $$;
revoke all on function cga_document_private.request_expired_cleanup() from public,anon,authenticated,service_role;
grant execute on function cga_document_private.request_expired_cleanup() to authenticated;
create function public.cga_request_expired_cleanup() returns text
language sql security invoker set search_path='' as $$select cga_document_private.request_expired_cleanup()$$;
revoke all on function public.cga_request_expired_cleanup() from public,anon,authenticated,service_role;
grant execute on function public.cga_request_expired_cleanup() to authenticated;
commit;
