import {test} from "node:test";
import assert from "node:assert/strict";
import {decodeRecipientIntent,normalizeExtraRecipients,providerRecipients,makeQueuedRecipientPayload} from "../supabase/functions/portfolio-crm-mail/mail-recipients.mjs";
import {deliverMail} from "../supabase/functions/portfolio-crm-mail/delivery.mjs";
import {classifyDispatchResult} from "../supabase/functions/portfolio-crm-scheduled/dispatch-result.mjs";
const id="00000000-0000-4000-8000-000000000001",user={id},reply=(status,data)=>({status,data});
const base={id,context:"general_multi_v1",recipient:"main@example.invalid",sender:"hola@christianarleo.com",subject:"Synthetic",body:"Synthetic",additional_to:["Other@example.invalid"],cc:[" COPY@example.invalid "],bcc:["hidden@example.invalid"]};
test("versioned recipient intent and legacy-compatible queue sentinel",()=>{
 const i=decodeRecipientIntent(base);
 assert.equal(i.context,"general");assert.equal(i.primary,base.recipient);assert.deepEqual(i.extra,{additional_to:["other@example.invalid"],cc:["copy@example.invalid"],bcc:["hidden@example.invalid"]});
 const q={...makeQueuedRecipientPayload(i),context:"general"};
 assert.equal(q.recipient,"");assert.deepEqual(decodeRecipientIntent(q),i);
 assert.throws(()=>decodeRecipientIntent({...base,context:"general"}));
 assert.throws(()=>decodeRecipientIntent({...q,recipient:"main@example.invalid"}));
 assert.throws(()=>decodeRecipientIntent({...base,recipient_contract:"unknown"}));
});
test("invalid lists, injection, duplicates and size fail closed",()=>{
 for(const change of [{bcc:"x@example.invalid"},{cc:[null]},{cc:["abc\r\n@example.invalid"]},{cc:["main@example.invalid"]},{cc:["hidden@example.invalid"]},{cc:Array.from({length:10},(_,i)=>i+"@example.invalid")}])assert.throws(()=>decodeRecipientIntent({...base,...change}));
 assert.throws(()=>normalizeExtraRecipients({cc:["X@example.invalid","x@example.invalid"]}));
});
test("multi-recipient disabled cannot reserve, enqueue or fetch",async()=>{
 const fail=()=>{throw Error("side effect")};
 for(const input of [base,{...base,...makeQueuedRecipientPayload(decodeRecipientIntent(base)),context:"general"}]){
 const r=await deliverMail({db:{rpc:fail},user,input,reply,enqueue:fail,fetcher:fail});
 assert.equal(r.data.status,"multi_recipient_disabled");}
 assert.equal(classifyDispatchResult("multi_recipient_disabled").status,"failed");
});
test("queue preserves all groups without creating reservation",async()=>{
 let queued;
 const r=await deliverMail({db:{rpc:()=>{throw Error("reserve")}},user,input:base,reply,multiRecipientEnabled:true,enqueue:async p=>{queued=p;return reply(200,{status:"scheduled"});},fetcher:()=>{throw Error("send")}});
 assert.equal(r.data.status,"scheduled");assert.equal(queued.recipient,"");
 assert.deepEqual(decodeRecipientIntent(queued),decodeRecipientIntent(base));
});
test("provider consumes only confirmed reservation, BCC not in To or CC",async()=>{
 let args,body,patch;
 const intent=decodeRecipientIntent(base);
 const db={rpc:async(name,p)=>{args=[name,p];return {data:{status:"reserved",sender:base.sender,recipient:base.recipient,...intent.extra}}},from:()=>({update:v=>{patch=v;return {eq(){return this},select(){return this},maybeSingle:async()=>({data:{id}})}}})};
 const r=await deliverMail({db,user,input:base,reply,multiRecipientEnabled:true,fetcher:async(_u,o)=>{body=JSON.parse(o.body);return {ok:true,status:200,json:async()=>({id:"fixture"})}}});
 assert.equal(r.data.status,"accepted");assert.equal(args[0],"cga_reserve_mail_recipients");assert.deepEqual(args[1].p_bcc,intent.extra.bcc);
 assert.deepEqual(body.to,["main@example.invalid","other@example.invalid"]);assert.deepEqual(body.cc,["copy@example.invalid"]);assert.deepEqual(body.bcc,["hidden@example.invalid"]);assert.equal(patch.status,"accepted");assert.equal(Object.hasOwn(r.data,"bcc"),false);
 assert.throws(()=>providerRecipients({recipient:base.recipient,...intent.extra,bcc:[]},intent));
});
test("conflict or inconsistent reservation never sends",async()=>{
 for(const data of [{status:"conflict"},{status:"reserved",sender:base.sender,recipient:base.recipient,additional_to:[],cc:[],bcc:[]}]){
 const r=await deliverMail({db:{rpc:async()=>({data})},user,input:base,reply,multiRecipientEnabled:true,fetcher:()=>{throw Error("unexpected send")}});
 assert.ok(["conflict","uncertain"].includes(r.data.status));}
});

test("lead multi-recipient intent requires the explicitly confirmed primary",async()=>{
 const lead={...base,context:"followup_multi_v1",lead_id:id,expected_recipient:"lead@example.invalid"};
 delete lead.recipient;
 assert.equal(decodeRecipientIntent(lead).primary,"lead@example.invalid");
 assert.throws(()=>decodeRecipientIntent({...lead,expected_recipient:undefined}));
 assert.throws(()=>decodeRecipientIntent({...lead,cc:["lead@example.invalid"]}));
 let args;const r=await deliverMail({db:{rpc:async(_n,p)=>{args=p;return {data:{status:"recipient_changed"}}}},user,input:lead,reply,multiRecipientEnabled:true,fetcher:()=>{throw Error("must not send")}});
 assert.equal(r.data.status,"recipient_changed");assert.equal(args.p_recipient,"lead@example.invalid");
});

test("unsettled address status does not expose another actor's prior delivery",async()=>{
 for(const result of [{data:{status:"uncertain_previous"}},{error:{code:"P0001",message:"cga_recipient_uncertain"}}]){
  const r=await deliverMail({db:{rpc:async()=>result},user,input:base,reply,multiRecipientEnabled:true,fetcher:()=>{throw Error("must not send")}});
  assert.deepEqual(r.data,{status:"contact_blocked"});
 }
});
