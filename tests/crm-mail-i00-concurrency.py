"""R05: deterministic multi-session PostgreSQL races, no network or real delivery."""
import subprocess
import time
import json
import os

CONTAINER = "cga-i00-pg"
BASE = ["docker", "exec", "-i", CONTAINER, "psql", "-X", "-U", "postgres", "-qAt", "-v", "ON_ERROR_STOP=1"]
ACTOR = "00000000-0000-4000-8000-000000000001"
ADMIN = f"""set request.jwt.claim.sub='{ACTOR}'; set request.jwt.claims='{{"email":"admin1@example.invalid"}}'; set role authenticated; """
SERVICE = "set role service_role; "
TIMEOUT = "set statement_timeout='15s'; set lock_timeout='12s'; "
LOCK = "select pg_advisory_xact_lock(120039871,20261127);"

def call(sql, ok=True):
    p = subprocess.run(BASE, input=TIMEOUT+sql, text=True, capture_output=True, timeout=20)
    if ok and p.returncode:
        raise AssertionError(p.stderr)
    return p

def scalar(sql):
    return call(sql).stdout.strip().splitlines()[-1]

def assert_eq(sql, expected):
    actual = scalar(sql)
    assert actual == expected, (sql, actual, expected)

def start(label, sql):
    return subprocess.Popen(BASE, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True), f"set application_name='{label}'; "+TIMEOUT+sql

def submit(label, sql):
    p, source = start(label, sql)
    p.stdin.write(source)
    p.stdin.close()
    p.stdin = None
    return p

def finish(p, error=None):
    stdout, stderr = p.communicate(timeout=20)
    if error:
        assert p.returncode != 0 and error in stderr, (stdout, stderr)
    else:
        assert p.returncode == 0, (stdout, stderr)
    return stdout.strip()

def wait_for(label, predicate):
    deadline = time.monotonic()+8
    while time.monotonic()<deadline:
        if scalar(f"select exists(select 1 from pg_stat_activity where application_name='{label}' and ({predicate}));")=="t":
            return
        time.sleep(.08)
    raise AssertionError(f"session {label} did not reach expected wait: {predicate}")

def race(label, first, second, error=None):
    # The first transaction holds the global transaction lock while sleeping.
    # Verify the contender actually blocks on that lock, not merely runs later.
    a = submit(label+"_a", "begin; "+LOCK+first+"; select pg_sleep(3); commit;")
    b = None
    try:
        wait_for(label+"_a", "wait_event='PgSleep'")
        b = submit(label+"_b", second+";")
        wait_for(label+"_b", "wait_event_type='Lock' and wait_event='advisory'")
        left=finish(a)
        right=finish(b,error)
        print("PASS",label,flush=True)
        return left,right
    finally:
        for p in (a,b):
            if p is not None and p.poll() is None:
                p.kill()
                p.communicate()

def reserve(mid,cats="array['general','prospectos']",subject="Race reserve"):
    # Each independent scenario has its own address; retries of the same ID retain identical intent.
    # The unresolved-recipient guard correctly rejects a different ID while an earlier one is pending.
    recipient=f"race-{mid}@example.invalid"
    return f"select public.reserve_portfolio_crm_general_mail('{mid}','{ACTOR}','{recipient}','{subject}','Body',null,'hola@christianarleo.com',{cats})"

def classify(mid,cats):
    return f"select public.cga_mailbox_set_categories('{{}}'::uuid[],array['{mid}']::uuid[],{cats})"

def action(mid,act,direction="outbound"):
    ids=f"array['{mid}']::uuid[]"
    return f"select public.cga_mailbox_update_states('{act}',"+(ids+",'{}'::uuid[]" if direction=="inbound" else "'{}'::uuid[],"+ids)+")"

def inbound(mid,pid,old=True):
    age="now()-interval '9 days'" if old else "now()"
    call(f"insert into public.portfolio_crm_inbound(id,provider_email_id,sender,subject,body,received_at) values('{mid}','{pid}','race@example.invalid','Race inbound','Body',{age});")

def trash(mid,dir,age):
    call(f"update public.portfolio_crm_{dir}_state set deleted_at=now()-interval '{age}',deleted_by='{ACTOR}' where message_id='{mid}';")

def run():
    # 1. Same identifier, two independent sessions: one reservation, one pending.
    mid="70000000-0000-4000-8000-000000000001"
    a,b=race("r05_same_id",SERVICE+reserve(mid),SERVICE+reserve(mid,"array['prospectos','general']"))
    assert '"status": "reserved"' in a and '"status": "pending"' in b,(a,b)
    assert_eq(f"select count(*) from public.portfolio_crm_mail where id='{mid}';","1")
    assert_eq(f"select category_ids::text from public.portfolio_crm_mail_reservation_categories where message_id='{mid}';","{general,prospectos}")
    # 2. Same identifier, different category intent: contender fails closed.
    mid2="70000000-0000-4000-8000-000000000002"
    a,b=race("r05_intent_conflict",SERVICE+reserve(mid2,subject="Different intent"),SERVICE+reserve(mid2,"array['clientes']",subject="Different intent"))
    assert '"status": "reserved"' in a and '"status": "conflict"' in b,(a,b)
    # 3. Concurrent classification is serialized: no merged/partial categories.
    race("r05_classify",ADMIN+classify(mid,"array['clientes','general']"),ADMIN+classify(mid,"array['alertas','proyectos']"))
    assert_eq(f"select array_agg(category_id order by category_id)::text from public.portfolio_crm_outbound_category_links where outbound_id='{mid}';","{alertas,proyectos}")
    assert_eq(f"select category_ids::text from public.portfolio_crm_mail_reservation_categories where message_id='{mid}';","{general,prospectos}")
    # 4. Retry races with reclassification: original intent wins, no new reservation.
    a,b=race("r05_retry_classify",ADMIN+classify(mid,"array['clientes']"),SERVICE+reserve(mid))
    assert '"status": "pending"' in b,b
    # 5. Trash wins over classification of a final message.
    call(f"update public.portfolio_crm_mail set status='accepted' where id='{mid}';")
    race("r05_trash_classify",ADMIN+action(mid,"trash"),ADMIN+classify(mid,"array['alertas']"),"message_in_trash")
    assert_eq(f"select array_agg(category_id)::text from public.portfolio_crm_outbound_category_links where outbound_id='{mid}';","{clientes}")
    # 6. Restore first, then purge: recent trash is restored and not removed.
    restored="71000000-0000-4000-8000-000000000001"
    inbound(restored,"a1000000-0000-4000-8000-000000000001")
    trash(restored,"inbound","6 days")
    race("r05_restore_purge",ADMIN+action(restored,"restore","inbound"),"select cga_mail_private.purge_expired_trash(100)")
    assert_eq(f"select count(*) from public.portfolio_crm_inbound_state where message_id='{restored}' and deleted_at is null;","1")
    # 7. Purge first, restore loses: no resurrected state.
    expired="71000000-0000-4000-8000-000000000002"
    inbound(expired,"a1000000-0000-4000-8000-000000000002")
    trash(expired,"inbound","8 days")
    race("r05_purge_restore","select cga_mail_private.purge_expired_trash(100)",ADMIN+action(expired,"restore","inbound"),"message_not_found_or_forbidden")
    assert_eq(f"select count(*) from public.portfolio_crm_inbound where id='{expired}';","0")
    # 8. Replay races with purge: trigger sees committed tombstone.
    replay="71000000-0000-4000-8000-000000000003"
    inbound(replay,"a1000000-0000-4000-8000-000000000003")
    trash(replay,"inbound","8 days")
    race("r05_purge_replay","select cga_mail_private.purge_expired_trash(100)",SERVICE+"insert into public.portfolio_crm_inbound(id,provider_email_id,sender,subject,body) values('71000000-0000-4000-8000-000000000004','a1000000-0000-4000-8000-000000000003','race@example.invalid','Replay','Body')","cga_retired_inbound_id")
    assert_eq("select count(*) from public.portfolio_crm_inbound where provider_email_id='a1000000-0000-4000-8000-000000000003';","0")
    assert_eq(SERVICE+"select public.cga_is_retired_inbound('a1000000-0000-4000-8000-000000000003');","t")
    # 9. Purge wins over classification: failure is explicit, not false success.
    gone="71000000-0000-4000-8000-000000000005"
    inbound(gone,"a1000000-0000-4000-8000-000000000005")
    trash(gone,"inbound","8 days")
    race("r05_purge_classify","select cga_mail_private.purge_expired_trash(100)",ADMIN+f"select public.cga_mailbox_set_categories(array['{gone}']::uuid[],'{{}}'::uuid[],array['clientes'])","message_not_found_or_forbidden")
    assert_eq(f"select count(*) from public.portfolio_crm_inbound_category_links where inbound_id='{gone}';","0")
    # 10. Outbound purge and retry: retained delivery ledger and snapshot, no re-reserve.
    call(f"update public.portfolio_crm_mail set created_at=now()-interval '9 days' where id='{mid}';")
    trash(mid,"outbound","8 days")
    a,b=race("r05_purge_reserve","select cga_mail_private.purge_expired_trash(100)",SERVICE+reserve(mid))
    assert '"status": "conflict"' in b,b
    assert_eq(f"select count(*) from public.portfolio_crm_mail where id='{mid}' and status='accepted' and body='[Contenido eliminado]';","1")
    assert_eq(f"select category_ids::text from public.portfolio_crm_mail_reservation_categories where message_id='{mid}';","{general,prospectos}")
    assert_eq("select count(*) from cron.job where jobname='cga-crm-mail-trash-purge';","0")
    print("R05: 10 verified overlapping transaction scenarios; no external delivery.",flush=True)
    def multi(mid, primary, hidden):
        return "select public.cga_reserve_mail_recipients('{}','{}','{}',null,'CGM20 race','Body','general',null,'hola@christianarleo.com',array['general'],'{{}}','{{}}',array['{}'])".format(mid,ACTOR,primary,hidden)
    m1="72000000-0000-4000-8000-000000000001"
    a,b=race("cgm20_same_intent",SERVICE+multi(m1,"r-multi1@example.invalid","r-hidden1@example.invalid"),SERVICE+multi(m1,"r-multi1@example.invalid","r-hidden1@example.invalid"))
    assert '"status": "reserved"' in a and '"status": "pending"' in b,(a,b)
    assert_eq("select count(*) from public.portfolio_crm_mail_reservation_recipients where message_id='{}';".format(m1),"1")
    m2="72000000-0000-4000-8000-000000000002"
    a,b=race("cgm20_changed_bcc",SERVICE+multi(m2,"r-multi2@example.invalid","r-hidden2@example.invalid"),SERVICE+multi(m2,"r-multi2@example.invalid","r-hidden-changed@example.invalid"))
    assert '"status": "reserved"' in a and '"status": "conflict"' in b,(a,b)
    print("CGM20: two overlapping recipient-reservation scenarios.",flush=True)

if __name__ == "__main__":
    run()
