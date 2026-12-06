do $$begin
 if has_table_privilege('authenticated','public.portfolio_crm_scheduled_mail','SELECT') or has_function_privilege('anon','public.cga_enqueue_scheduled_mail(uuid,uuid,jsonb,timestamptz)','EXECUTE') then raise exception 'privilege leak';end if;
end$$;
set role service_role;
do $$declare r jsonb;begin
 r:=public.cga_enqueue_scheduled_mail('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','{"id":"00000000-0000-4000-8000-000000000002","context":"general","categories":["general","prospectos"]}',clock_timestamp()+interval '5 minutes');
 if r->>'status'<>'schedule_disabled' then raise exception 'gate failed';end if;
end$$;
reset role;
update public.portfolio_crm_schedule_control set enabled=true;
set role service_role;
do $$declare r jsonb; t timestamptz:=clock_timestamp()+interval '5 minutes';begin
 r:=public.cga_enqueue_scheduled_mail('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','{"id":"00000000-0000-4000-8000-000000000002","context":"general","categories":["general","prospectos"]}',t);
 if r->>'status'<>'scheduled' then raise exception 'enqueue failed';end if;
 r:=public.cga_enqueue_scheduled_mail('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','{"id":"00000000-0000-4000-8000-000000000002","context":"general","categories":["general","prospectos"]}',t);
 if r->>'existing'<>'true' then raise exception 'idempotency failed';end if;
 if (select payload->'categories' from public.portfolio_crm_scheduled_mail where id='00000000-0000-4000-8000-000000000002')<>'["general","prospectos"]'::jsonb then raise exception 'scheduled categories not persisted';end if;
 r:=public.cga_enqueue_scheduled_mail('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','{"id":"00000000-0000-4000-8000-000000000002","context":"general","categories":["general","clientes"]}',t);
 if r->>'status'<>'conflict' then raise exception 'category mismatch did not conflict';end if;
 if public.cga_claim_scheduled_mail(repeat('a',64)) is not null then raise exception 'nonce bypass';end if;
end$$;
reset role;
update public.portfolio_crm_scheduled_mail set scheduled_at=clock_timestamp()-interval '1 minute';
insert into cga_mail_schedule_private.nonce values(encode(sha256(convert_to(repeat('a',64),'UTF8')),'hex'),clock_timestamp()+interval '2 minutes');
set role service_role;
do $$declare r jsonb;begin
 r:=public.cga_claim_scheduled_mail(repeat('a',64));if r->>'id'<>'00000000-0000-4000-8000-000000000002' then raise exception 'claim failed';end if;
 if public.cga_claim_scheduled_mail(repeat('a',64)) is not null then raise exception 'nonce reuse';end if;
end$$;
reset role;
update public.portfolio_crm_scheduled_mail set claimed_at=clock_timestamp()-interval '11 minutes';
select cga_mail_schedule_private.dispatch();
do $$begin if (select status from public.portfolio_crm_scheduled_mail limit 1)<>'uncertain' then raise exception 'crash retry unsafe';end if;end$$;
select 'scheduled mail contract passed' as result;
