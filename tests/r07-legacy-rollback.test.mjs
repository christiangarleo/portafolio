import {test} from "node:test";
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {validateDraft as currentValidate} from "../admin/mail-drafts.js";
import {decodeRecipientIntent,makeQueuedRecipientPayload} from "../supabase/functions/portfolio-crm-mail/mail-recipients.mjs";
const root=process.env.CGA_R07_LEGACY_ROOT;
assert.ok(root,"exact legacy checkout required");
const old=await import(pathToFileURL(resolve(root,"admin/mail-drafts.js")));
const {deliverMail:oldDeliver}=await import(pathToFileURL(resolve(root,"supabase/functions/portfolio-crm-mail/delivery.mjs")));
const sender="hola@christianarleo.com",accounts=[sender],id="10000000-0000-4000-8000-000000000001";
const v1={v:1,sender,to:"main@example.invalid",subject:"Synthetic",source:"Body",rich:false,signature:"",reply:null,attempt:null};
const intent=decodeRecipientIntent({context:"general_multi_v1",recipient:v1.to,bcc:["hidden@example.invalid"]});
const queued={id,context:"general",sender,subject:v1.subject,body:v1.source,categories:["general"],...makeQueuedRecipientPayload(intent)};
test("legacy V1 drafts remain readable; current reader supplies default classification",()=>{
 assert.deepEqual(old.validateDraft(v1,accounts),v1);
 assert.deepEqual(currentValidate(v1,accounts).categories,["general"]);
});
test("V2 cannot silently degrade to a single-recipient legacy draft",()=>{
 const v2={...v1,v:2,categories:["general"],recipient_fields:{additional_to:"",cc:"",bcc:"hidden@example.invalid"}};
 assert.throws(()=>old.validateDraft(v2,accounts));
 assert.equal(currentValidate(v2,accounts).recipient_fields.bcc,"hidden@example.invalid");
});
test("legacy V1 validation omits non-default classification: rollback blocker, not compatibility",()=>{
 const classified={...v1,categories:["clientes"]};
 assert.equal(old.validateDraft(classified,accounts).categories,undefined);
 assert.deepEqual(currentValidate(classified,accounts).categories,["clientes"]);
});
test("old delivery rejects versioned multi-recipient queue before DB/provider calls",async()=>{
 let touched=0;const deny=()=>{touched++;throw Error("unexpected external operation")};
 const r=await oldDeliver({db:{rpc:deny,from:deny},user:{id},input:queued,key:"synthetic-unused",filesEnabled:false,reply:(http,data)=>({http,data}),fetcher:deny});
 assert.equal(r.data.status,"invalid");assert.equal(touched,0);
 assert.equal(decodeRecipientIntent(queued).extra.bcc[0],"hidden@example.invalid");
});
test("old delivery accepts legacy single recipient and invokes only mock reservation",async()=>{
 const calls=[];const r=await oldDeliver({db:{rpc:async(name,args)=>{calls.push({name,args});return {data:{status:"pending"}}}},user:{id},input:{id,context:"general",recipient:v1.to,sender,subject:v1.subject,body:v1.source},key:"synthetic-unused",filesEnabled:false,reply:(http,data)=>({http,data}),fetcher:()=>{throw Error("provider forbidden")}});
 assert.equal(r.data.status,"pending");assert.equal(calls.length,1);assert.equal(calls[0].args.p_recipient,v1.to);
});
