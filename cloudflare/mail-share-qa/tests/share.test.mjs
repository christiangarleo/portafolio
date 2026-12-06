import {test} from "node:test";
import assert from "node:assert/strict";
import {webcrypto} from "node:crypto";
import {POLICY,chunks,joinChunks,fixture,eligible,mayIssue} from "../src/policy.mjs";
import worker,{ShareQa} from "../src/index.mjs";
if(!globalThis.crypto)globalThis.crypto=webcrypto;
class Store{
 data=new Map();alarmAt=null;queue=Promise.resolve();
 async get(k){return this.data.get(k);}
 async put(k,v){this.data.set(k,structuredClone(v));}
 async delete(k){this.data.delete(k);}
 async setAlarm(n){this.alarmAt=n;}
 transaction(fn){const next=this.queue.then(async()=>{const backup=structuredClone(this.data);try{return await fn(this);}catch(e){this.data=backup;throw e;}});this.queue=next.catch(()=>{});return next;}
}
function harness(enabled=true){const storage=new Store(),env={QA_ENABLED:String(enabled),QA_SECRET:"synthetic-test-secret-".repeat(3)},obj=new ShareQa({storage},env);env.SHARE_QA={idFromName:n=>n,get:()=>obj};return {storage,obj,env,call:(path,token,auth=true)=>worker.fetch(new Request("https://qa.example"+path,{method:"POST",headers:{...(auth?{Authorization:"Bearer "+env.QA_SECRET}:{}),...(token?{"Content-Type":"application/json"}:{})},...(token?{body:JSON.stringify({token})}:{})}),env)};}
test("5 MiB split and reassemble; reject invalid size or missing chunk",()=>{const a=new Uint8Array(POLICY.maxBytes);a[0]=3;a[a.length-1]=9;assert.deepEqual(joinChunks(chunks(a),a.length),a);assert.throws(()=>chunks(new Uint8Array(POLICY.maxBytes+1)));assert.throws(()=>joinChunks(chunks(a).slice(1),a.length));});
test("fixture PDF xref points to cross-reference table",()=>{const s=new TextDecoder().decode(fixture());assert.ok(s.startsWith("%PDF-1.4"));assert.equal(s.slice(Number(s.match(/startxref\n(\d+)/)[1]),Number(s.match(/startxref\n(\d+)/)[1])+4),"xref");});
test("policy expires exactly and enforces rolling day",()=>{assert.equal(mayIssue(0,POLICY.dayMs-1),false);assert.equal(mayIssue(0,POLICY.dayMs),true);assert.equal(eligible({hash:"a",expires:10,requests:0},"a",10),false);});
test("disabled or missing secret denies all operations",async()=>{assert.equal((await harness(false).call("/qa/create")).status,403);assert.equal((await harness().call("/qa/create",undefined,false)).status,403);});
test("one synthetic issuance, hash only, atomic cap, private attachment, revoke, no reissue",async()=>{const h=harness();const result=await h.call("/qa/create");assert.equal(result.status,201);const {token}=await result.json();assert.notEqual((await h.storage.get("meta")).hash,token);assert.ok(h.storage.alarmAt);assert.equal((await h.call("/qa/create")).status,429);assert.equal((await h.call("/qa/redeem","b".repeat(64))).status,404);const responses=await Promise.all(Array.from({length:12},()=>h.call("/qa/redeem",token)));assert.equal(responses.filter(r=>r.status===200).length,10);assert.equal(responses.filter(r=>r.status===404).length,2);const r=responses.find(r=>r.status===200);assert.equal(r.headers.get("Content-Type"),"application/pdf");assert.match(r.headers.get("Cache-Control"),/no-store/);assert.deepEqual(new Uint8Array(await r.arrayBuffer()),fixture());assert.equal((await h.call("/qa/revoke",token)).status,200);assert.equal((await h.call("/qa/redeem",token)).status,404);assert.equal(await h.storage.get("chunk:0"),undefined);assert.equal((await h.call("/qa/create")).status,429);});
test("expired fixture denied and alarm purges bytes",async()=>{const h=harness();const {token}=await (await h.call("/qa/create")).json();const m=await h.storage.get("meta");await h.storage.put("meta",{...m,expires:Date.now()-1});assert.equal((await h.call("/qa/redeem",token)).status,404);await h.obj.alarm();assert.equal(await h.storage.get("meta"),undefined);assert.equal(await h.storage.get("chunk:0"),undefined);});
test("create refuses arbitrary bodies",async()=>{const h=harness();assert.equal((await h.call("/qa/create","a".repeat(64))).status,400);assert.equal(await h.storage.get("meta"),undefined);});
