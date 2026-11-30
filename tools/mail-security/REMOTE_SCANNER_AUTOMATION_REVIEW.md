# CGA Mail — automation review (MAIL-03.5)
Status: REVIEW, NOT DEPLOYED. No real attachments sent by this change.

Verified 2026-11-29 (Lima): Render pilot live; Supabase probe HTTP 200 control + EICAR, 3.55s reported; PDF/ZIP and auth negatives approved. Cold start not verified. Supabase Free Cached Egress 7.746/5 GB; uncached 0.492/5 GB; 113/500000 invocations. Public assets migration PR #26 merged, Pages job 46339951386 success. Browser production verification and next-cycle egress measurement outstanding.

Design: process only pending immutable stored objects; one file per execution, 5 MiB cap, 115s HTTP deadline, 4min lease, 3 attempts, backoff 5/10 min. Separate shadow ledger, no change to authoritative scan_status or RLS; no_match does not equal clean. Existing ClamAV may independently release files; before processing real mail, explicitly approve handling of disagreements and Render data processing/privacy. A match in the shadow ledger is not itself a quarantine enforcement mechanism. No service-role key leaves Supabase. Scheduler checks eligibility before invoking; no keep-alive calls, no unconditional Edge invocations. Proposed 5min cadence <= 288/day when continuously backlogged. pg_cron and pg_net available but not installed. Use Vault for dedicated job token, gateway-compatible JWT and fixed endpoint. Confirm job-token configuration without printing it. Feature flag CGA_SCANNER_SHADOW_ENABLED defaults disabled. No scheduler installed.

Acceptance gates:
1. Review SQL grants, RLS, service_role storage visibility, locking, stale leases, retry exhaustion and rollback in a disposable test transaction; no production writes yet.
2. Run typecheck, synthetic worker tests (missing token, disabled flag, empty queue, corrupt SHA, oversize, timeout, 429, unexpected JSON, replay lease, duplicate jobs, all statuses); verify no access by anon/authenticated and no writes to authoritative scan fields.
3. Run probe after Render inactivity; validate cold-start elapsed <115s, or fail closed and retry.
4. Validate actual production public asset URLs, PDFs and video; monitor Cached Egress and grace period.
5. Verify Render Free service limits/privacy/retention, agree shadow-processing scope and conflict policy before any real bytes are sent.
6. Apply reviewed SQL, deploy worker with verify_jwt=true, feature flag false, then synthetic end-to-end test; use dedicated scheduler credential and bounded conditional cron. Explicitly approve activation and verify PC-off case.
7. Separate decision for replacing ClamAV and allowing downloads; no automatic clean mapping.

Rollback: disable shadow flag and unschedule job; preserve ledger/history; remove worker only after review. No deletion of production objects or current scanner. This review does not authorize a security downgrade.

## Controlled worker deployment
Real processing hard-disabled in this build (in addition to environment flag). JWT required; synthetic/status routes require existing dedicated probe token, never job token. Fixed control + EICAR and local invalid-SHA check share scanBytes with future worker. No real object access or database writes in test routes. SQL transaction QA passed in isolated schema with rollback verified; no production queue created. Synthetic HTTP test does not constitute integrated real queue/storage test; that gate remains outstanding. No cron installed. Remove test route or rotate dedicated probe token before live activation.

## Queue and Storage QA lane
User approved installing additive queue and connecting a synthetic attachment, real mail remains hard-disabled. Migration cga_mail_remote_scanner_queue_and_qa_isolation applied; fixed QA UUID and hash, source_file_id null, separate private cga-mail-scanner-qa bucket, restrictive RLS for anon/authenticated. SQL isolated schema tests passed and rollback confirmed. Existing six clean attachments untouched. Worker storage_qa mode authenticates via probe token, uses only fixed 21-byte control, creates bucket via Storage API, uploads without upsert, verifies exact SHA, claims only fixed fixture, calls common readStorage/scanBytes, persists result and verifies readback. Fixture and ledger retained for audit; no real mail record created. No cron. E2E request still requires operator dashboard test; no transfer of actual mail authorized.
