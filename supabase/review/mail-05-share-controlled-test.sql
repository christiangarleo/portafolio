-- One-time controlled production fixture test. General sharing remains disabled.
alter table public.cga_mail_share_cleanup_control add column test_until timestamptz;
create function public.guard_cga_mail_share_test_insert()
returns trigger language plpgsql security invoker set search_path to 'pg_catalog'
as $guard$
declare v_enabled boolean; v_until timestamptz; v_now timestamptz;
begin
 perform pg_advisory_xact_lock(120039871,20261201);
 v_now:=clock_timestamp();
 select enabled,test_until into v_enabled,v_until from public.cga_mail_share_cleanup_control where id=true;
 if v_enabled is true then return new;end if;
 if v_until is null or v_until<=v_now
 or new.filename<>'CGA-MAIL-05.3-QA.pdf' or new.size<>603
 or new.sha<>'911f89ed76c92f76995e49ba31b5649d52483a01f97ccaf022bd9a8e6bd9c628'
 or new.expires_at>v_until or new.expires_at>v_now+interval '15 minutes'
 or exists(select 1 from public.cga_mail_outbound_shares)
 then raise exception 'controlled_test_only' using errcode='23514';end if;
 return new;
end
$guard$;
revoke all on function public.guard_cga_mail_share_test_insert() from public,anon,authenticated,service_role;
grant execute on function public.guard_cga_mail_share_test_insert() to service_role;
create trigger cga_mail_share_test_insert_guard before insert on public.cga_mail_outbound_shares for each row execute function public.guard_cga_mail_share_test_insert();
