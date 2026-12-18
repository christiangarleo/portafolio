import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildVerifiedCvNotice } from "../supabase/functions/portfolio-cv-portal/verified-notices.mjs";

const NOW=Date.parse("2026-12-17T18:00:00.000Z");
const leadId="62bb6d65-bc35-442f-a17d-3e68cc99a905";
const base={leadId,kind:"solicitud_cv",createdAt:"2026-12-17T16:42:12.000Z",security:"verified"};

test("only a recent Turnstile-verified CV request qualifies; QA and legacy stay silent", async () => {
  const run=payload=>buildVerifiedCvNotice(payload,{now:NOW});
  assert.equal(await run({...base,security:"legacy"}),null);
  assert.equal(await run({...base,security:"required"}),null);
  assert.equal(await run({...base,security:"unavailable"}),null);
  assert.equal(await run({...base,kind:"proyecto"}),null);
  assert.equal(await run({...base,kind:"in_house"}),null);
  assert.equal(await run({...base,isQa:true}),null);
  assert.equal(await run({...base,leadId:"not-an-id"}),null);
  assert.equal(await run({...base,createdAt:"2026-12-16T17:00:00.000Z"}),null);
  assert.equal(await run({...base,createdAt:"2026-12-17T19:00:00.000Z"}),null);
});

test("private candidate is anonymous, hour-bucketed and idempotent", async () => {
  const a=await buildVerifiedCvNotice({...base,email:"private@example.com",contact_name:"Do not expose"},{now:NOW});
  const b=await buildVerifiedCvNotice(base,{now:NOW});
  const c=await buildVerifiedCvNotice({...base,leadId:"62bb6d65-bc35-442f-a17d-3e68cc99a906"},{now:NOW});
  assert.deepEqual(a,b);
  assert.notEqual(a.id,c.id);
  assert.match(a.id,/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  assert.deepEqual(Object.keys(a).sort(),["id","occurred_at","type","verified"]);
  assert.equal(a.occurred_at,"2026-12-17T16:00:00.000Z");
  assert.equal(a.type,"cv_requested");
  assert.equal(a.verified,false);
  assert.ok(!JSON.stringify(a).includes(leadId));
  assert.ok(!JSON.stringify(a).includes("private@example.com"));
});

test("server-only side effect is limited to legacy CV path after evidence-backed insert", () => {
  const source=readFileSync(new URL("../supabase/functions/portfolio-cv-portal/index.ts",import.meta.url),"utf8");
  const legacy=source.slice(source.indexOf('if (input.action === "lead")'));
  assert.match(legacy,/scheduleLeadNotification\(savedLead as ConfirmationLead,security\);[\s\S]*scheduleVerifiedCvNotice\(savedLead as NotificationLead,security,/);
  assert.match(source,/security!=="verified" \|\| isQa/);
  assert.match(source,/ignoreDuplicates:true/);
  assert.match(source,/input\.cga_qa === true \|\| input\.test_mode === true \|\| input\.qa_mode === true/);
  const projection=source.slice(source.indexOf("async function persistVerifiedCvNotice"),source.indexOf("// Private access:"));
  assert.doesNotMatch(projection,/contact_name|company_name|email|phone|ruc/);
});

test("active v3 contact preference is evidence of contact request, never a CV request",async()=>{
 const run=payload=>buildVerifiedCvNotice({...base,...payload},{now:NOW});
 for(const kind of ["in_house","proyecto"]){
  const candidate=await run({kind,contactPreference:"contactame"});
  assert.equal(candidate.type,"contact_requested");
  assert.equal(candidate.verified,false);
  assert.equal(await run({kind,contactPreference:"empresa_contacta"}),null);
  assert.equal(await run({kind,contactPreference:"contactame",isQa:true}),null);
  assert.equal(await run({kind,contactPreference:"contactame",security:"legacy"}),null);
 }
 const source=readFileSync(new URL("../supabase/functions/portfolio-cv-portal/index.ts",import.meta.url),"utf8");
 const v3=source.slice(source.indexOf('if (input.action === "lead_v3")'),source.indexOf('if (input.action === "lead_v2")'));
 assert.match(v3,/scheduleVerifiedCvNotice\(savedLead as NotificationLead,security,[\s\S]*,preference\)/);
});
