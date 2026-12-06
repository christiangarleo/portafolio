# CGA Mail — Cloudflare Share QA (NOT PRODUCTION)

Isolated Worker + SQLite-backed Durable Object. Existing cga-mail-do-qa remains unchanged. No Supabase, R2, D1, external network, DNS changes, production integration or billing activation. Deploy only after dashboard confirms Workers Free, SQLite DO and no payment/upgrade requirement. If not, stop. Free allowances and provider terms not verified as of 2026-12-02. No real PDFs or user data. All endpoints require QA_SECRET, including redeem; production recipient access and operator auth are separate future tasks.

## Local
From cloudflare/mail-share-qa: node --test tests/share.test.mjs (Node 22+). Mock storage validates logic, NOT actual Cloudflare runtime.

## Cloudflare dashboard (manual, after commercial gate)
Create separate Worker cga-mail-share-qa from repository christiangarleo/portafolio, branch pilot/cloudflare-mail-share-qa, root cloudflare/mail-share-qa. No build command; deploy command npx wrangler deploy. Disable preview deployments. Do not configure custom domains or routes. QA_ENABLED defaults false. Add QA_SECRET as a private runtime secret (random >=32 chars, never commit or share), verify SHARE_QA SQLite migration binding. Enable QA_ENABLED=true ONLY for the controlled synthetic test and disable immediately afterwards; confirm config not overwritten by subsequent build.

## QA contract
All POST, Authorization: Bearer <QA_SECRET>. No query string. Use private HTTP test client, no token/secret in terminal history or logs. /qa/create (empty body) creates one fixed synthetic PDF, returns token once, 15 min expiration. /qa/redeem and /qa/revoke JSON {"token":"<returned token>"}; redeem returns PDF attachment; revoke removes chunks and meta. /qa/status empty body returns no token or hash. Maximum 1 issuance per rolling 24 hours; 1 slot, 10 successful authorization requests, atomic counter. 64 KiB chunks; 5 MiB maximum in local policy, only the small fixed fixture is actually accepted. Alarm removes expired data; check status and storage metrics. Revoke after one controlled real test; disable QA. Never enable billing to complete this pilot. No public document downloads yet. The free provider cap is separate from internal issuance limit; this pilot is not proof of real cost or production readiness.

## 2026-12-03 — First connected build
Operator reports Worker created and Git connection restored; branch and root confirmed from dashboard. Trigger initial isolated build with QA_ENABLED=false. No runtime secret or data upload at this step. Verify deployment, SQLite binding and free-plan status before any authenticated synthetic test. Do not upgrade or enable billing on failure.
