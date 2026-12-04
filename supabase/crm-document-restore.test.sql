\set ON_ERROR_STOP on
-- Synthetic restored DB only. This file must never be applied to production.
set role service_role;
do $$begin
 if (select count(*) from public.resolve_portfolio_request_publication(repeat('c',64),'QA-B'))<>1 then raise exception 'live grant lost after restore';end if;
 if exists(select 1 from public.resolve_portfolio_request_publication(repeat('c',64),'QA-A')) then raise exception 'cross company grant';end if;
 if exists(select 1 from public.resolve_portfolio_request_publication(repeat('b',64),'QA-B')) then raise exception 'revoked grant revived';end if;
end$$;
reset role;
set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","email":"a@example.invalid"}',false);
do $$begin
 begin update public.portfolio_cv_leads set cv_document_id=null where id='00000000-0000-4000-8000-000000000032';raise exception 'direct assignment write after restore';exception when insufficient_privilege then null;end;
 begin insert into storage.objects(bucket_id,name) values('cv-personalizados','qa-restored.pdf');raise exception 'legacy upload after restore';exception when insufficient_privilege then null;end;
 perform public.set_portfolio_request_publication('00000000-0000-4000-8000-000000000032',(select cv_document_id from public.portfolio_cv_leads where id='00000000-0000-4000-8000-000000000032'),null);
end$$;
reset role;
set role service_role;
do $$begin if exists(select 1 from public.resolve_portfolio_request_publication(repeat('c',64),'QA-B')) then raise exception 'restored grant cannot revoke';end if;end$$;
reset role;
select 'PASS restore preserves grant, isolation, write restrictions and revocation' result;
