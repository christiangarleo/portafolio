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
psql_run < tests/r07-preflight-dependencies.sql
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
# Catalog-derived scheduler RPCs already loaded; dispatcher is deliberately absent.
psql_run < tests/r07-dependency-check.sql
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
 'purge_audit',(select jsonb_agg(to_jsonb(m) order by direction,message_id) from public.portfolio_crm_mail_purge_audit m));
SQL
}
new_snapshot > "$tmp/before-reapply"
psql_run < supabase/crm-mail-i00-final-cut.review.sql
psql_run < supabase/crm-mail-schedule-actions.review.sql
new_snapshot > "$tmp/after-reapply"
cmp "$tmp/before-reapply" "$tmp/after-reapply"
echo "PASS R07 migration reapply preserves legacy and I00 data"
psql_run < tests/r07-dependency-check.sql
echo "R07 preliminary: catalog-derived tables and legacy reservation RPC; not full production equivalence."
