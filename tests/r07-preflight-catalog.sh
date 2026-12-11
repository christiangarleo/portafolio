#!/usr/bin/env bash
set -euo pipefail
container=cga-r07-pg
docker run --rm -d --name "$container" --network none -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17.12@sha256:97fb53376be3e4fb1a8a61421daa69dcc3bf2fa39bda3259f5245f9a455af1a9
tmp=$(mktemp -d)
trap 'docker rm -f "$container" >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT
ready=0
for i in $(seq 1 60); do if docker exec "$container" pg_isready -h 127.0.0.1 -U postgres; then ready=1; break; fi; sleep 1; done
test "$ready" = 1
db=postgres
psql_run(){ docker exec -i "$container" psql -X -U postgres -d "$db" -v ON_ERROR_STOP=1 "$@"; }
test "$(psql_run -qAt -c 'show server_version_num')" = 170012
psql_run < tests/r07-preflight-catalog.sql
psql_run < tests/r07-preflight-dependencies.sql
quota_catalog(){ psql_run -qAt -c "select pg_get_functiondef(p.oid) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('reserve_portfolio_crm_general_mail','reserve_portfolio_crm_mail') order by p.proname,pg_get_function_identity_arguments(p.oid)"; }
quota_catalog > "$tmp/quota-before"
psql_run < supabase/crm-mail-limit-90.review.sql
quota_catalog > "$tmp/quota-after"
cmp "$tmp/quota-before" "$tmp/quota-after"
echo "PASS R08 recorded quota migration reproduces catalog-shaped legacy RPCs"
psql_run < tests/r07-preflight-seed.sql
snapshot(){
 psql_run -qAt <<'SQL'
select jsonb_build_object(
 'mail',(select jsonb_agg(to_jsonb(m) order by id) from public.portfolio_crm_mail m),
 'inbound',(select jsonb_agg(to_jsonb(m) order by id) from public.portfolio_crm_inbound m),
 'files',(select jsonb_agg(to_jsonb(m) order by id) from public.portfolio_crm_files m),
 'attachments',(select jsonb_agg(to_jsonb(m) order by file_id) from public.portfolio_crm_inbound_attachments m),
 'drafts',(select jsonb_agg(to_jsonb(m) order by user_id) from public.portfolio_crm_drafts m),
 'scheduled',(select jsonb_agg(to_jsonb(m) order by id) from public.portfolio_crm_scheduled_mail m),
 'leads',(select jsonb_agg(to_jsonb(m) order by id) from public.portfolio_cv_leads m),
 'documents',(select jsonb_agg(to_jsonb(m) order by id) from public.portfolio_cv_documents m),
 'file_cleanup',(select jsonb_agg(to_jsonb(m) order by file_id) from cga_document_private.file_cleanup m),
 'schedule_control',(select jsonb_agg(to_jsonb(m) order by id) from public.portfolio_crm_schedule_control m),
 'nonces',(select jsonb_agg(to_jsonb(m) order by digest) from cga_mail_schedule_private.nonce m));
SQL
}
snapshot > "$tmp/before"
# Custom-format backup of the synthetic baseline only. Isolated container has no network.
docker exec "$container" pg_dump -U postgres -d "$db" --format=custom > "$tmp/baseline.dump"
test -s "$tmp/baseline.dump"
# Inject a failure inside the existing transaction before COMMIT.
python3 - <<'PY' > "$tmp/fault.sql"
from pathlib import Path
s=Path("supabase/crm-mail-i00-final-cut.review.sql").read_text()
assert s.count("\ncommit;")==1
print(s.replace("\ncommit;","\nselect 1/0;\ncommit;"))
PY
if psql_run < "$tmp/fault.sql" >"$tmp/fault.log" 2>&1; then echo "Expected transaction failure"; exit 1; fi
grep -q "division by zero" "$tmp/fault.log"
test "$(psql_run -qAt -c "select to_regclass('public.portfolio_crm_inbound_state') is null")" = t
snapshot > "$tmp/after-fault"
cmp "$tmp/before" "$tmp/after-fault"
echo "PASS R07 preliminary atomic migration failure"
psql_run < supabase/crm-mail-i00-final-cut.review.sql
snapshot > "$tmp/before-schedule-actions"
# The second transaction must also fail atomically, leaving I00 additive schema and legacy rows intact.
python3 - <<'PY' > "$tmp/schedule-fault.sql"
from pathlib import Path
s=Path("supabase/crm-mail-schedule-actions.review.sql").read_text()
assert s.count("\ncommit;")==1
print(s.replace("\ncommit;","\nselect 1/0;\ncommit;"))
PY
if psql_run < "$tmp/schedule-fault.sql" >"$tmp/schedule-fault.log" 2>&1; then echo "Expected scheduler actions transaction failure"; exit 1; fi
grep -q "division by zero" "$tmp/schedule-fault.log"
test "$(psql_run -qAt -c "select to_regprocedure('public.cga_schedule_make_due(uuid,uuid,timestamptz)') is null and to_regprocedure('public.cga_mailbox_list_personal(text,text,text,boolean,text,integer,integer,boolean,text,text,boolean)') is not null")" = t
snapshot > "$tmp/after-schedule-fault"
cmp "$tmp/before-schedule-actions" "$tmp/after-schedule-fault"
echo "PASS R07 atomic scheduler actions failure preserves I00 and baseline"
psql_run < supabase/crm-mail-schedule-actions.review.sql
snapshot > "$tmp/after-migration"
cmp "$tmp/before" "$tmp/after-migration"
echo "PASS R07 preliminary preserved baseline rows"
psql_run < tests/r07-preflight-check.sql
psql_run < tests/i00-cco-minimization.sql
psql_run < tests/r08-reconciliation.sql
# Catalog-derived scheduler RPCs already loaded; dispatcher is deliberately absent.
psql_run < tests/r07-dependency-check.sql
docker cp supabase/crm-mail-i00-rollback-preflight.sql "$container":/tmp/r07-gate.sql
docker cp supabase/crm-mail-i00-rollback-preflight.sql "$container":/tmp/crm-mail-i00-rollback-preflight.sql
docker cp supabase/crm-mail-i00-rollback-assert.review.sql "$container":/tmp/crm-mail-i00-rollback-assert.review.sql
assert_rollback_denied(){
 if psql_run -f /tmp/crm-mail-i00-rollback-assert.review.sql >"$tmp/assert-rollback.log" 2>&1; then
  echo "Expected incompatible catalog to abort the rollback preflight"; exit 1
 fi
 grep -q 'cga_rollback_blocked' "$tmp/assert-rollback.log"
 echo "PASS R07 hard-stop rollback preflight denies incompatible catalog"
}
assert_rollback_denied
psql_run -qAt < tests/r07-rollback-guard.sql > "$tmp/rollback.log"
cat "$tmp/rollback.log"
grep -q 'R07 rollback pause preserves synthetic V2 draft and queue' "$tmp/rollback.log"
python3 - "$tmp/rollback.log" <<'PY'
import json,sys
lines=open(sys.argv[1]).read().splitlines()
rows=[line.split("|",1) for line in lines if line.startswith(("t|{","f|{"))]
assert len(rows)==3,rows
for (flag,raw),expected_pause_blocker in zip(rows,[0,1,1]):
    counts=json.loads(raw)
    assert flag=="f" and counts["draft_version_or_classification"]==1 and counts["active_or_uncertain_schedule"]==1 and counts["scheduler_not_paused"]==expected_pause_blocker,counts
print("PASS R07 rollback gate blocks incompatible data with queue paused; enabled or absent scheduler controls fail closed")
PY
# Reapply both candidate migrations against nonempty NEW schema. Preserve
# every synthetic baseline row and all I00 data, including private snapshots.
psql_run < tests/r07-reapply-seed.sql
new_snapshot(){
 snapshot
 psql_run -qAt <<'SQL'
select jsonb_build_object(
 'inbound_state',(select jsonb_agg(to_jsonb(m) order by message_id) from public.portfolio_crm_inbound_state m),
 'outbound_state',(select jsonb_agg(to_jsonb(m) order by message_id) from public.portfolio_crm_outbound_state m),
 'categories',(select jsonb_agg(to_jsonb(m) order by category_id) from public.portfolio_crm_mail_categories m),
 'inbound_categories',(select jsonb_agg(to_jsonb(m) order by inbound_id,category_id) from public.portfolio_crm_inbound_category_links m),
 'outbound_categories',(select jsonb_agg(to_jsonb(m) order by outbound_id,category_id) from public.portfolio_crm_outbound_category_links m),
 'reservation_categories',(select jsonb_agg(to_jsonb(m) order by message_id) from public.portfolio_crm_mail_reservation_categories m),
 'recipient_snapshots',(select jsonb_agg(to_jsonb(m) order by message_id) from public.portfolio_crm_mail_reservation_recipients m),
 'preferences',(select jsonb_agg(to_jsonb(m) order by user_id,file_id) from public.portfolio_crm_file_preferences m),
 'inbound_personal_tags',(select jsonb_agg(to_jsonb(m) order by user_id,message_id) from public.portfolio_crm_inbound_personal_tags m),
 'outbound_personal_tags',(select jsonb_agg(to_jsonb(m) order by user_id,message_id) from public.portfolio_crm_outbound_personal_tags m),
 'mailbox_preferences',(select jsonb_agg(to_jsonb(m) order by user_id) from public.portfolio_crm_mailbox_preferences m),
 'purge_audit',(select jsonb_agg(to_jsonb(m) order by direction,message_id) from public.portfolio_crm_mail_purge_audit m),
 'recipient_suppressions',(select jsonb_agg(to_jsonb(m) order by address) from public.portfolio_crm_recipient_suppressions m),
 'hold_events',(select jsonb_agg(to_jsonb(m) order by event_id) from cga_mail_private.recipient_hold_events m));
SQL
}
# Compare effective catalog structure as well as all data across reapply.
catalog_snapshot(){
 psql_run -qAt <<'SQL'
with namespaces as (select oid,nspname from pg_namespace where nspname in ('public','cga_mail_private','cga_mail_schedule_private','cga_document_private'))
select jsonb_build_object(
 'schemas',(select jsonb_agg(jsonb_build_array(n.nspname,pg_get_userbyid(p.nspowner),array(select acl::text from unnest(coalesce(p.nspacl,acldefault('n'::"char",p.nspowner))) acl order by acl::text collate "C")::text) order by n.nspname) from namespaces n join pg_namespace p on p.oid=n.oid),
 'default_acls',(select jsonb_agg(jsonb_build_array(pg_get_userbyid(d.defaclrole),coalesce(n.nspname,''),d.defaclobjtype,array(select acl::text from unnest(d.defaclacl) acl order by acl::text collate "C")::text) order by pg_get_userbyid(d.defaclrole),coalesce(n.nspname,''),d.defaclobjtype) from pg_default_acl d left join pg_namespace n on n.oid=d.defaclnamespace where d.defaclnamespace=0 or n.nspname in(select nspname from namespaces)),
 'relations',(select jsonb_agg(jsonb_build_array(n.nspname,c.relname,c.relkind,c.relrowsecurity,c.relforcerowsecurity,pg_get_userbyid(c.relowner),array(select acl::text from unnest(coalesce(c.relacl,acldefault(case when c.relkind='S' then 's'::"char" else 'r'::"char" end,c.relowner))) acl order by acl::text collate "C")::text) order by n.nspname,c.relname) from pg_class c join namespaces n on n.oid=c.relnamespace where c.relkind in ('r','p','v','m','S')),
 'columns',(select jsonb_agg(jsonb_build_array(n.nspname,c.relname,a.attname,format_type(a.atttypid,a.atttypmod),a.attnotnull,case when a.attacl is null then null else array(select acl::text from unnest(a.attacl) acl order by acl::text collate "C")::text end,pg_get_expr(d.adbin,d.adrelid)) order by n.nspname,c.relname,a.attnum) from pg_class c join namespaces n on n.oid=c.relnamespace join pg_attribute a on a.attrelid=c.oid and a.attnum>0 and not a.attisdropped left join pg_attrdef d on d.adrelid=c.oid and d.adnum=a.attnum where c.relkind in ('r','p','v','m')),
 'constraints',(select jsonb_agg(jsonb_build_array(n.nspname,c.relname,k.conname,pg_get_constraintdef(k.oid)) order by n.nspname,c.relname,k.conname) from pg_constraint k join pg_class c on c.oid=k.conrelid join namespaces n on n.oid=c.relnamespace),
 'indexes',(select jsonb_agg(jsonb_build_array(schemaname,tablename,indexname,indexdef) order by schemaname,tablename,indexname) from pg_indexes where schemaname in (select nspname from namespaces)),
 'policies',(select jsonb_agg(to_jsonb(p) order by schemaname,tablename,policyname) from pg_policies p where schemaname in (select nspname from namespaces)),
 'functions',(select jsonb_agg(jsonb_build_array(n.nspname,p.proname,pg_get_function_identity_arguments(p.oid),pg_get_functiondef(p.oid),case when p.proacl is null then null else array(select acl::text from unnest(p.proacl) acl order by acl::text collate "C")::text end) order by n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)) from pg_proc p join namespaces n on n.oid=p.pronamespace where p.prokind='f'),
 'triggers',(select jsonb_agg(jsonb_build_array(n.nspname,c.relname,t.tgname,t.tgenabled,pg_get_triggerdef(t.oid)) order by n.nspname,c.relname,t.tgname) from pg_trigger t join pg_class c on c.oid=t.tgrelid join namespaces n on n.oid=c.relnamespace where not t.tgisinternal)
);
SQL
}
new_snapshot > "$tmp/before-reapply"
catalog_snapshot > "$tmp/catalog-before-reapply"
# Prove the reported owner-only/NULL equivalence using PostgreSQL itself.
# Deliberately add a grant in the disposable fixture and require a changed snapshot.
psql_run -qAt <<'SQL'
do $acl_proof$
declare r record; role_name text; privilege_name text;
begin
 for r in select oid,relowner,relacl from pg_class where oid in
  ('cga_mail_private.recipient_hold_events'::regclass,'cga_mail_private.active_recipient_holds'::regclass)
 loop
  if coalesce(r.relacl,acldefault('r',r.relowner)) is distinct from acldefault('r',r.relowner)
   then raise exception 'hold relation has unexpected explicit grant';end if;
  foreach role_name in array array['anon','authenticated','service_role'] loop
   foreach privilege_name in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'] loop
    if has_table_privilege(role_name,r.oid,privilege_name) then raise exception 'hold relation accessible to %',role_name;end if;
   end loop;
  end loop;
 end loop;
end$acl_proof$;
SQL
psql_run -c 'grant select on cga_mail_private.recipient_hold_events to authenticated'
catalog_snapshot > "$tmp/catalog-with-unauthorized-grant"
if cmp -s "$tmp/catalog-before-reapply" "$tmp/catalog-with-unauthorized-grant"; then echo "ACL regression escaped comparison"; exit 1; fi
psql_run -c 'revoke select on cga_mail_private.recipient_hold_events from authenticated'
catalog_snapshot > "$tmp/catalog-after-acl-probe"
cmp "$tmp/catalog-before-reapply" "$tmp/catalog-after-acl-probe"
echo "PASS R07 owner-default ACL equivalence and real unauthorized grant negative"
psql_run < supabase/crm-mail-i00-final-cut.review.sql
psql_run < supabase/crm-mail-schedule-actions.review.sql
new_snapshot > "$tmp/after-reapply"
cmp "$tmp/before-reapply" "$tmp/after-reapply"
catalog_snapshot > "$tmp/catalog-after-reapply"
# NULL relation/schema ACL represents PostgreSQL's built-in acldefault for the actual owner/type.
# Compare canonical effective grants, including owner, grantor, grantee, privileges and grant option.
# Column/function ACL comparisons and CHECK normalization remain strict.
# Emit exact semantic differences rather than an opaque byte offset on failure.
python3 - "$tmp/catalog-before-reapply" "$tmp/catalog-after-reapply" <<'PY'
import json,sys
from collections import Counter
before,after=[json.load(open(p)) for p in sys.argv[1:]]
if before!=after:
    for section in sorted(set(before)|set(after)):
        a=Counter(json.dumps(x,sort_keys=True,ensure_ascii=False) for x in (before.get(section) or []))
        b=Counter(json.dumps(x,sort_keys=True,ensure_ascii=False) for x in (after.get(section) or []))
        if a!=b:
            print("R07_CATALOG_DIFF",section,"removed",list((a-b).elements()),"added",list((b-a).elements()),flush=True)
    raise SystemExit("R07 effective catalog changed on reapply")
PY
cmp "$tmp/catalog-before-reapply" "$tmp/catalog-after-reapply"
echo "PASS R07 reapply preserves effective catalog, ACL, RLS, functions and triggers"
echo "PASS R07 migration reapply preserves legacy and I00 data"
psql_run < tests/r07-dependency-check.sql

# R07 recovery drill: restore both backup points to fresh databases, not the source.
# Capture the populated source rollback gate, not the earlier empty-candidate fixture.
psql_run -qAt < tests/r07-rollback-guard.sql > "$tmp/source-populated-rollback.log"
new_snapshot > "$tmp/source-after-guard"
cmp "$tmp/after-reapply" "$tmp/source-after-guard"
# Cluster-wide roles are the same synthetic fixture roles; this is not PITR or hosted Supabase restore.
docker exec "$container" pg_dump -U postgres -d "$db" --format=custom > "$tmp/candidate.dump"
test -s "$tmp/candidate.dump"
sha256sum "$tmp/baseline.dump" "$tmp/candidate.dump" | sed "s|$tmp/||g"
restore_fixture(){
 local name="$1" dump="$2"
 case "$name" in r07_baseline_restore|r07_candidate_restore) ;; *) return 1;; esac
 docker exec "$container" createdb -U postgres --template=template0 "$name"
 docker exec -i "$container" pg_restore -U postgres -d "$name" --exit-on-error --single-transaction < "$dump"
 db="$name"
 test "$(psql_run -qAt -c 'show server_version_num')" = 170012
}
restore_fixture r07_baseline_restore "$tmp/baseline.dump"
snapshot > "$tmp/baseline-restored"
cmp "$tmp/before" "$tmp/baseline-restored"
test "$(psql_run -qAt -c "select to_regclass('public.portfolio_crm_inbound_state') is null")" = t
psql_run < supabase/crm-mail-i00-final-cut.review.sql
psql_run < supabase/crm-mail-schedule-actions.review.sql
snapshot > "$tmp/baseline-restored-migrated"
cmp "$tmp/before" "$tmp/baseline-restored-migrated"
psql_run < tests/r07-preflight-check.sql
psql_run < tests/i00-cco-minimization.sql
psql_run < tests/r08-reconciliation.sql
psql_run < tests/r07-dependency-check.sql
echo "PASS R07 baseline backup restored in new DB and candidate migrations preserve original rows"

restore_fixture r07_candidate_restore "$tmp/candidate.dump"
new_snapshot > "$tmp/candidate-restored"
cmp "$tmp/after-reapply" "$tmp/candidate-restored"
catalog_snapshot > "$tmp/catalog-restored"
# pg_dump/pg_restore flattens the nested AND in this exact CHECK (run 48168053303).
# Accept only these two known equivalent expressions for the named constraint;
# all other catalog rows and fields remain exact, including reapply above.
python3 - "$tmp/catalog-after-reapply" "$tmp/catalog-restored" <<'PYRESTORE'
import json,sys
from collections import Counter
key=["public","portfolio_crm_mail_reservation_categories","portfolio_crm_mail_reservation_categories_category_ids_check"]
nested="CHECK ((((cardinality(category_ids) >= 1) AND (cardinality(category_ids) <= 3)) AND (array_position(category_ids, NULL::text) IS NULL)))"
flat="CHECK (((cardinality(category_ids) >= 1) AND (cardinality(category_ids) <= 3) AND (array_position(category_ids, NULL::text) IS NULL)))"
def normalize(catalog):
    # No generic stripping of parentheses, sorting of predicates, or exclusions.
    for row in catalog["constraints"]:
        if row[:3]==key and row[3] in (nested,flat):
            row[3]=flat
    return catalog
assert normalize({"constraints":[key+[nested]]})==normalize({"constraints":[key+[flat]]})
assert normalize({"constraints":[key+[nested.replace("<= 3","<= 4")]]})!=normalize({"constraints":[key+[flat]]})
assert normalize({"constraints":[["public","another_table",key[2],nested]]})!=normalize({"constraints":[["public","another_table",key[2],flat]]})
a,b=[normalize(json.load(open(p))) for p in sys.argv[1:]]
if a!=b:
    for section in sorted(set(a)|set(b)):
        x=Counter(json.dumps(v,sort_keys=True,ensure_ascii=False) for v in (a.get(section) or []))
        y=Counter(json.dumps(v,sort_keys=True,ensure_ascii=False) for v in (b.get(section) or []))
        if x!=y:
            print("R07_RESTORE_CATALOG_DIFF",section,"removed",list((x-y).elements()),"added",list((y-x).elements()),flush=True)
    raise SystemExit("R07 restored effective catalog changed")
print("PASS R07 restored catalog; effective relation/schema ACLs and exact known CHECK associative form")
PYRESTORE
psql_run < tests/i00-cco-minimization.sql
psql_run < tests/r08-reconciliation.sql
psql_run < tests/r07-dependency-check.sql
assert_rollback_denied
psql_run -qAt < tests/r07-rollback-guard.sql > "$tmp/restore-rollback.log"
# Compare ALL blocker counts and pause states against the populated source.
cmp "$tmp/source-populated-rollback.log" "$tmp/restore-rollback.log"
grep -q 'R07 rollback pause preserves synthetic V2 draft and queue' "$tmp/restore-rollback.log"
python3 - "$tmp/restore-rollback.log" <<'PYRESTORE'
import json,sys
rows=[l.split("|",1) for l in open(sys.argv[1]).read().splitlines() if l.startswith(("t|{","f|{"))]
assert len(rows)==3,rows
for (flag,raw),pause in zip(rows,[0,1,1]):
    counts=json.loads(raw)
    assert flag=="f" and counts["draft_version_or_classification"]>=1 and counts["active_or_uncertain_schedule"]>=1 and counts["scheduler_not_paused"]==pause,counts
PYRESTORE
new_snapshot > "$tmp/restored-after-guard"
cmp "$tmp/after-reapply" "$tmp/restored-after-guard"
echo "PASS R07 candidate backup restored in new DB; data, catalog and rollback guards preserved"
db=postgres
new_snapshot > "$tmp/source-after-restores"
cmp "$tmp/after-reapply" "$tmp/source-after-restores"
echo "PASS R07 source database unchanged by both recovery drills"
echo "R07 preliminary: catalog-derived tables and synthetic logical backup/restore; not hosted production equivalence."
