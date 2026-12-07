#!/usr/bin/env bash
set -euo pipefail
container=cga-r07-pg
docker run --rm -d --name "$container" --network none -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17.12
tmp=$(mktemp -d)
trap 'docker rm -f "$container" >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT
ready=0
for i in $(seq 1 60); do if docker exec "$container" pg_isready -h 127.0.0.1 -U postgres; then ready=1; break; fi; sleep 1; done
test "$ready" = 1
psql_run(){ docker exec -i "$container" psql -X -U postgres -v ON_ERROR_STOP=1 "$@"; }
test "$(psql_run -qAt -c 'show server_version_num')" = 170012
psql_run < tests/r07-preflight-catalog.sql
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
 'documents',(select jsonb_agg(to_jsonb(m) order by id) from public.portfolio_cv_documents m));
SQL
}
snapshot > "$tmp/before"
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
psql_run < supabase/crm-mail-schedule-actions.review.sql
snapshot > "$tmp/after-migration"
cmp "$tmp/before" "$tmp/after-migration"
echo "PASS R07 preliminary preserved baseline rows"
psql_run < tests/r07-preflight-check.sql
# Test rollback safety with actual published scheduler claim implementation.
# Load only the exact claim function from the existing reviewed scheduler SQL;
# do not load dispatcher, activation SQL, cron or any outbound network path.
python3 - <<'PY' > "$tmp/claim.sql"
from pathlib import Path
s=Path("supabase/crm-mail-scheduled.review.sql").read_text()
start=s.index("create function public.cga_claim_scheduled_mail(")
end=s.index("create function cga_mail_schedule_private.dispatch()",start)
print("create schema if not exists cga_mail_schedule_private;")
print("create table if not exists cga_mail_schedule_private.nonce(digest text primary key,expires_at timestamptz not null);")
print(s[start:end])
PY
psql_run < "$tmp/claim.sql"
docker cp supabase/crm-mail-i00-rollback-preflight.sql "$container":/tmp/r07-gate.sql
psql_run -qAt < tests/r07-rollback-guard.sql > "$tmp/rollback.log"
cat "$tmp/rollback.log"
grep -q 'R07 rollback pause preserves synthetic V2 draft and queue' "$tmp/rollback.log"
python3 - "$tmp/rollback.log" <<'PY'
import json,sys
lines=open(sys.argv[1]).read().splitlines()
rows=[line.split("|",1) for line in lines if line.startswith(("t|{","f|{"))]
assert len(rows)==1,rows
flag,counts=rows[0]
counts=json.loads(counts)
assert flag=="f" and counts["draft_version_or_classification"]==1 and counts["active_or_uncertain_schedule"]==1 and counts["scheduler_not_paused"]==0,counts
print("PASS R07 rollback gate blocks incompatible data with queue paused")
PY
echo "R07 preliminary: catalog-derived tables and legacy reservation RPC; not full production equivalence."
