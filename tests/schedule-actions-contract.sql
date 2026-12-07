\set ON_ERROR_STOP on
begin;
do $$begin
 if has_function_privilege('authenticated','public.cga_schedule_make_due(uuid,uuid,timestamptz)','EXECUTE') or has_function_privilege('anon','public.cga_schedule_recover_draft(uuid,uuid,timestamptz,jsonb,jsonb,uuid)','EXECUTE') then raise exception 'privilege leak';end if;
end$$;
set role service_role;
do $$
declare a uuid:='00000000-0000-4000-8000-000000000001'; b uuid:='00000000-0000-4000-8000-000000000009'; mid uuid:='91000000-0000-4000-8000-000000000001'; m2 uuid:='91000000-0000-4000-8000-000000000002'; t timestamptz:=clock_timestamp()+interval '1 hour'; p jsonb; d jsonb; r jsonb;
begin
 p:=jsonb_build_object('id',mid,'context','general','recipient','main@example.invalid','sender','hola@christianarleo.com','subject','Fixture','body','Original');
 d:='{"v":1,"sender":"hola@christianarleo.com","subject":"Fixture","to":"main@example.invalid","source":"Original","rich":false,"signature":"","reply":null,"attempt":null,"categories":["general"],"attachments":[]}'::jsonb;
 r:=public.cga_enqueue_scheduled_mail(mid,a,p,t);if r->>'status'<>'scheduled' then raise exception 'enqueue';end if;
 r:=public.cga_schedule_make_due(mid,b,t);if r->>'status'<>'not_pending' then raise exception 'cross actor due';end if;
 r:=public.cga_schedule_recover_draft(mid,b,t,p,d,gen_random_uuid());if r->>'status'<>'not_pending' then raise exception 'cross actor recover';end if;
 insert into public.portfolio_crm_drafts values(a,gen_random_uuid(),d,clock_timestamp());
 r:=public.cga_schedule_recover_draft(mid,a,t,p,d,gen_random_uuid());if r->>'status'<>'draft_exists' then raise exception 'draft overwritten';end if;
 if (select status from public.portfolio_crm_scheduled_mail where id=mid)<>'scheduled' then raise exception 'queue cancelled on collision';end if;
 r:=public.cga_schedule_make_due(mid,a,t);if r->>'status'<>'queued_now' then raise exception 'due failed';end if;
 if (select payload from public.portfolio_crm_scheduled_mail where id=mid) is distinct from p then raise exception 'payload altered';end if;
 r:=public.cga_schedule_recover_draft(mid,a,t,p,d,gen_random_uuid());if r->>'status'<>'not_pending' then raise exception 'stale transition';end if;
 p:=jsonb_set(p,'{id}',to_jsonb(m2::text));r:=public.cga_enqueue_scheduled_mail(m2,b,p,t);if r->>'status'<>'scheduled' then raise exception 'enqueue 2';end if;
 r:=public.cga_schedule_recover_draft(m2,b,t,p,d,gen_random_uuid());if r->>'status'<>'recovered' then raise exception 'recover failed';end if;
 if (select status from public.portfolio_crm_scheduled_mail where id=m2)<>'cancelled' or (select payload from public.portfolio_crm_drafts where user_id=b) is distinct from d then raise exception 'recovery not atomic';end if;
 r:=public.cga_schedule_make_due(m2,b,t);if r->>'status'<>'not_pending' then raise exception 'cancelled send';end if;
end$$;
reset role;
rollback;
select 'schedule actions contract passed';
