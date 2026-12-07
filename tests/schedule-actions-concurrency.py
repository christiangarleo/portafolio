"""Two independent psql sessions against synthetic scheduler; no provider calls."""
import runpy
from pathlib import Path
h=runpy.run_path(str(Path(__file__).with_name("crm-mail-i00-concurrency.py")))
call,scalar,submit,finish,wait_for=h["call"],h["scalar"],h["submit"],h["finish"],h["wait_for"]
call.__globals__["BASE"]=["docker","exec","-i","cga-schedule-pg","psql","-X","-U","postgres","-qAt","-v","ON_ERROR_STOP=1"]
A="00000000-0000-4000-8000-000000000001"
S="set role service_role; "
D="""'{"v":1,"sender":"hola@christianarleo.com","subject":"Race","to":"race@example.invalid","source":"Original","rich":false,"signature":"","reply":null,"attempt":null,"categories":["general"],"attachments":[]}'::jsonb"""
def seed(n,due=False):
    mid=f"92000000-0000-4000-8000-{n:012d}"
    time="clock_timestamp()-interval '5 minutes'" if due else "clock_timestamp()+interval '2 hours'"
    call(f"""insert into public.portfolio_crm_scheduled_mail(id,actor_id,payload,scheduled_at)
      values('{mid}','{A}',jsonb_build_object('id','{mid}','context','general','recipient','race@example.invalid','sender','hola@christianarleo.com','subject','Race','body','Original'),{time});""")
    stamp=scalar(f"select scheduled_at::text from public.portfolio_crm_scheduled_mail where id='{mid}'")
    return mid,stamp
def recover(mid,t):
    return f"select public.cga_schedule_recover_draft('{mid}','{A}','{t}',(select payload from public.portfolio_crm_scheduled_mail where id='{mid}'),{D},gen_random_uuid())"
def due(mid,t):
    return f"select public.cga_schedule_make_due('{mid}','{A}','{t}')"
def state(mid):
    return scalar(f"select status from public.portfolio_crm_scheduled_mail where id='{mid}'")
def nonce(ch):
    token=ch*64
    call(f"insert into cga_mail_schedule_private.nonce values(encode(sha256(convert_to('{token}','UTF8')),'hex'),clock_timestamp()+interval '2 minutes')")
    return f"select coalesce(public.cga_claim_scheduled_mail('{token}')::text,'empty')"
def race(name,first,second,blocked=True):
    left=submit(name+"_a","begin; "+S+first+"; select pg_sleep(3); commit;")
    right=None
    try:
        wait_for(name+"_a","wait_event='PgSleep'")
        right=submit(name+"_b",S+second+";")
        if blocked:wait_for(name+"_b","wait_event_type='Lock'")
        else:
            # SKIP LOCKED must finish before the first transaction releases its row.
            result=finish(right);assert left.poll() is None,"claim did not skip locked row"
            return finish(left),result
        return finish(left),finish(right)
    finally:
        for proc in (left,right):
            if proc is not None and proc.poll() is None:proc.kill();proc.communicate()
def clear():
    call(f"delete from public.portfolio_crm_drafts where user_id='{A}'; update public.portfolio_crm_scheduled_mail set status='cancelled' where status='scheduled';")
def done(label):
    print("PASS "+label,flush=True)
clear()
m,t=seed(1)
a,b=race("recover_vs_due",recover(m,t),due(m,t))
assert '"status": "recovered"' in a and '"status": "not_pending"' in b and state(m)=="cancelled",(a,b)
done("recover_vs_due")
clear()
m,t=seed(2)
a,b=race("due_vs_recover",due(m,t),recover(m,t))
assert '"status": "queued_now"' in a and '"status": "not_pending"' in b and state(m)=="scheduled",(a,b)
assert scalar(f"select count(*) from public.portfolio_crm_drafts where user_id='{A}'")=="0"
done("due_vs_recover")
clear()
m,t=seed(3,True)
a,b=race("claim_vs_recover",nonce("b"),recover(m,t))
assert m in a and '"status": "not_pending"' in b and state(m)=="dispatching",(a,b)
done("claim_vs_recover")
clear()
m,t=seed(4,True)
a,b=race("recover_vs_claim",recover(m,t),nonce("c"),False)
assert '"status": "recovered"' in a and b=="empty" and state(m)=="cancelled",(a,b)
done("recover_vs_claim")
clear()
m,t=seed(5);m2,t2=seed(6)
a,b=race("two_recoveries",recover(m,t),recover(m2,t2))
assert '"status": "recovered"' in a and '"status": "draft_exists"' in b and state(m)=="cancelled" and state(m2)=="scheduled",(a,b)
assert scalar(f"select count(*) from public.portfolio_crm_drafts where user_id='{A}'")=="1"
done("two_recoveries")
clear()
print("SCHEDULE_ACTIONS: 5 concurrent scenarios verified; no external delivery.",flush=True)
