\set ON_ERROR_STOP on
-- Isolated PostgreSQL 17.12 benchmark after SQL contract. All synthetic rows rolled back.
-- No provider, network, cron, real data or production performance claims.
begin;
set local statement_timeout='90s';
set local lock_timeout='5s';
create temporary table bench_samples(scale integer,scenario text,elapsed_ms numeric);
grant insert,select on bench_samples to authenticated;
-- 500, 2000 and 5000 inbound + matching outbound; one long thread, small groups, singletons.
-- Old timestamps avoid exercising the live 24-hour recipient quota.
create function pg_temp.seed_thread_bench(lo integer,hi integer) returns void language plpgsql as $$
begin
 insert into public.portfolio_crm_inbound(id,provider_email_id,sender,recipients,subject,body,received_at)
 select ('a1100000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,
        ('a1200000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,
        'benchmark@example.invalid',array['hola@christianarleo.com'],
        'I00Bench '||i,'Synthetic benchmark bench-token-'||lpad(i::text,12,'0')||' '||repeat('x',128),clock_timestamp()-interval '30 days'+i*interval '1 second'
 from generate_series(lo,hi) i;
 insert into public.portfolio_crm_mail(id,actor_id,recipient,sender,subject,body,context,status,created_at,accepted_at,in_reply_to)
 select ('a1300000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,
        '00000000-0000-4000-8000-000000000001','benchmark@example.invalid','hola@christianarleo.com',
        'I00Bench out '||i,'Synthetic benchmark', 'general','accepted',
        clock_timestamp()-interval '30 days'+i*interval '1 second',clock_timestamp()-interval '30 days'+i*interval '1 second',
        ('a1100000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid
 from generate_series(lo,hi) i;
 update public.portfolio_crm_inbound m set outbound_id=('a1300000-0000-4000-8000-'||lpad((i-1)::text,12,'0'))::uuid
 from generate_series(lo,hi) i
 where m.id=('a1100000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid
   and i>1 and (i<=250 or (i>250 and i<=2000 and mod(i-251,5)<>0));
end$$;
create function pg_temp.measure_thread_bench(n integer) returns void language plpgsql security invoker as $$
declare i integer; scenario text; started timestamptz; result jsonb; expected integer; key text:='inbound:a1100000-0000-4000-8000-000000000001';
begin
 -- First iteration cold-ish; report all five samples and separate distribution, not production SLA.
 foreach scenario in array array['messages','grouped','long_thread','drilldown','search'] loop
  for i in 1..5 loop
   started:=clock_timestamp();
   if scenario='long_thread' then
    result:=public.cga_mailbox_thread('inbound','a1100000-0000-4000-8000-000000000001',50);
    expected:=499;
   elsif scenario='drilldown' then
    result:=public.cga_mailbox_list_personal('received',null,null,false,'I00Bench',30,0,true,key,null,true);
    expected:=250;
   elsif scenario='grouped' then
    result:=public.cga_mailbox_list_personal('received',null,null,false,'I00Bench',30,0,true,null,null,true);
    expected:=1+least(greatest(n-250,0),1750)/5+greatest(n-2000,0);
   elsif scenario='search' then
    result:=public.cga_mailbox_list_personal('received',null,null,false,'bench-token-000000000001',30,0,true,null,null,true);
    expected:=1;
   else
    result:=public.cga_mailbox_list_personal('received',null,null,false,'I00Bench',30,0,false,null,null,true);
    expected:=n;
   end if;
   insert into bench_samples values(n,scenario,extract(epoch from clock_timestamp()-started)*1000);
   if (result->>'total')::integer is distinct from expected then raise exception 'benchmark count mismatch %, %, expected %, got %',n,scenario,expected,result->>'total';end if;
   if jsonb_array_length(result->'items')<>least(expected,case when scenario='long_thread' then 50 else 30 end) then raise exception 'benchmark page mismatch';end if;
   if scenario='drilldown' and exists(select 1 from jsonb_array_elements(result->'items') v where v->>'thread_key'<>key or (v->>'matching_count')::integer<>250) then raise exception 'drilldown key/count mismatch';end if;
  end loop;
 end loop;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"email":"admin1@example.invalid"}',true);
select pg_temp.seed_thread_bench(1,500);
analyze public.portfolio_crm_inbound;
analyze public.portfolio_crm_mail;
set role authenticated;
select pg_temp.measure_thread_bench(500);
reset role;
select pg_temp.seed_thread_bench(501,2000);
analyze public.portfolio_crm_inbound;
analyze public.portfolio_crm_mail;
set role authenticated;
select pg_temp.measure_thread_bench(2000);
reset role;
select pg_temp.seed_thread_bench(2001,5000);
analyze public.portfolio_crm_inbound;
analyze public.portfolio_crm_mail;
set role authenticated;
select pg_temp.measure_thread_bench(5000);
reset role;
-- Stress the same 10,000-row fixture with a 1,000-node connected chain.
-- Connect the 50 existing five-message groups to the first chain; next group starts at 501.
update public.portfolio_crm_inbound m set outbound_id=('a1300000-0000-4000-8000-'||lpad((i-1)::text,12,'0'))::uuid
from generate_series(251,500) i where m.id=('a1100000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid;
set role authenticated;
do $stress$
declare i integer; started timestamptz; r jsonb; k text:='inbound:a1100000-0000-4000-8000-000000000001';
begin
 for i in 1..5 loop
  started:=clock_timestamp();
  r:=public.cga_mailbox_list_personal('received',null,null,false,'I00Bench',30,30,true,k,null,true);
  insert into bench_samples values(5000,'stress_drilldown',extract(epoch from clock_timestamp()-started)*1000);
  if (r->>'total')::integer<>500 or jsonb_array_length(r->'items')<>30 or exists(select 1 from jsonb_array_elements(r->'items') v where v->>'thread_key'<>k or (v->>'matching_count')::integer<>500) then raise exception 'stress drilldown count or key mismatch';end if;
  started:=clock_timestamp();
  r:=public.cga_mailbox_thread('inbound','a1100000-0000-4000-8000-000000000001',50);
  insert into bench_samples values(5000,'stress_long_thread',extract(epoch from clock_timestamp()-started)*1000);
  if (r->>'total')::integer<>999 or jsonb_array_length(r->'items')<>50 then raise exception 'stress thread count mismatch';end if;
 end loop;
end$stress$;
reset role;
-- Preliminary engineering budgets, not a product SLA. Keep evidence even if a budget fails.
select 'I00_BENCH '||jsonb_build_object('inbound',scale,'outbound',scale,'scenario',scenario,'samples',count(*),
 'p50_ms',round(percentile_cont(0.5) within group(order by elapsed_ms)::numeric,2),
 'p95_ms',round(percentile_cont(0.95) within group(order by elapsed_ms)::numeric,2),
 'max_ms',round(max(elapsed_ms),2),'budget_ms',case when scenario in ('grouped','drilldown','stress_drilldown') then 5000 else 2000 end,
 'budget_pass',max(elapsed_ms)<=case when scenario in ('grouped','drilldown','stress_drilldown') then 5000 else 2000 end)::text
from bench_samples group by scale,scenario order by scale,scenario;
rollback;
