import {test} from "node:test";
import assert from "node:assert/strict";
import {webcrypto} from "node:crypto";
import {pathToFileURL} from "node:url";
import {resolve} from "node:path";
import {createShareBridge} from "../supabase/functions/portfolio-cv-portal/document-share-bridge.mjs";
import {assignedSource} from "../supabase/functions/portfolio-cv-portal/library-access.mjs";
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const {ShareVault,createWorker,createEdgeGuard}=await import(pathToFileURL(resolve(process.env.CGA_SHARE_QA_ROOT,"cloudflare/mail-share-core/src/adapter.mjs")).href);
const origin="https://compartir.christianarleo.com",key="a".repeat(64),bridgeKey="b".repeat(64),referenceKey="c".repeat(64),owner="00000000-0000-4000-8000-000000000001",file="00000000-0000-4000-8000-000000000021";
const bytes=new TextEncoder().encode("%PDF-1.4\nsynthetic document\n%%EOF\n");
const sha=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
class Store {
 data=new Map();queue=Promise.resolve();alarm=null;
 async get(k){return structuredClone(this.data.get(k));}async put(k,v){this.data.set(k,structuredClone(v));}async delete(k){this.data.delete(k);}
 async getAlarm(){return this.alarm;}async setAlarm(t){this.alarm=t;}async deleteAlarm(){this.alarm=null;}
 transaction(fn){const p=this.queue.then(async()=>{const old=structuredClone(this.data),alarm=this.alarm;try{return await fn(this);}catch(e){this.data=old;this.alarm=alarm;throw e;}});this.queue=p.catch(()=>{});return p;}
}
test("real bridge + real Worker/core: one canonical PDF, legacy compatibility, scan revalidation, revocation",async()=>{
 const row={id:file,user_id:owner,name:"CV.pdf",mime:"application/pdf",size:bytes.length,sha,scan_sha:sha,scan_status:"clean",library_kind:"general",library_archived:false};
 let reads=0;const db={auth:{getUser:async token=>token==="fixture"?{data:{user:{id:owner,email:"owner@example.invalid"}}}:{error:true}},from(table){const filters={};const q={select(){return q},eq(k,v){filters[k]=v;return q},async maybeSingle(){return {data:table==="portfolio_cv_admins"?{user_id:owner,approved_email:"owner@example.invalid"}:filters.id===file&&filters.user_id===owner?{...row}:null}}};return q;},storage:{from(bucket){assert.equal(bucket,"cga-mail-files");return {download:async path=>{assert.equal(path,owner+"/"+file);reads++;return {data:new Blob([bytes])}}};}}};
 const storage=new Store(),env={SHARE_ENABLED:"true",SHARE_ORIGIN:origin,SHARE_MODE:"own",ADMIN_KEY:key,SHARE_BRIDGE_KEY:bridgeKey};
 const worker=createWorker(createEdgeGuard(()=>0));const bridge=createShareBridge({db,bridgeKey,referenceKey,fetcher:(url,opts)=>worker.fetch(new Request(url,opts),env)});
 const vault=new ShareVault({storage},env,async reference=>{const r=await bridge(new Request("https://example.invalid",{method:"POST",headers:{"X-CGA-Bridge-Key":bridgeKey}}),{action:"share_read",reference});if(r.status!==200)throw Error("denied");return r.bytes;});
 env.SHARE_VAULT={idFromName:x=>x,get:()=>({fetch:req=>vault.fetch(req)})};
 const call=(path,body,session,raw=false)=>worker.fetch(new Request(origin+path,{method:"POST",headers:{Origin:origin,"Content-Type":raw?"application/pdf":"application/json",...(session?{Cookie:session}:{}),...(raw?{"X-Own-Document":"true","X-Filename":"Old.pdf","X-Document-Slug":"old","X-Expiry-Days":"7"}:{})},body:raw?body:JSON.stringify(body)}),env);
 const login=await call("/admin/share/api/login",{key});assert.equal(login.status,200);const session=login.headers.get("Set-Cookie").split(";")[0];
 const old=await call("/admin/share/api/create",bytes,session,true);assert.equal(old.status,201);const oldToken=new URL((await old.json()).link).hash.slice(3);
 env.SHARE_REFERENCE_ONLY="true";assert.equal((await call("/admin/share/api/create",bytes,session,true)).status,403);
 const issue=await bridge(new Request("https://example.invalid",{method:"POST",headers:{Authorization:"Bearer fixture"}}),{action:"share_issue",file_id:file,slug:"canonical",days:7});
 assert.equal(issue.status,200);const token=new URL(issue.body.link).hash.slice(3);const state=storage.data.get("state");const item=state.items.find(x=>x.slug==="canonical");assert.equal(item.count,0);assert.equal([...storage.data.keys()].filter(x=>x.startsWith("pdf:")).length,1);assert.equal(reads,0);
 assert.equal(assignedSource({library_file_id:file,storage_path:null},row).path,owner+"/"+file);
 const redeemed=await call("/api/redeem",{token,slug:"canonical"});assert.equal(redeemed.status,200);assert.deepEqual(new Uint8Array(await redeemed.arrayBuffer()),bytes);assert.equal(reads,1);
 row.scan_status="infected";assert.notEqual((await call("/api/redeem",{token,slug:"canonical"})).status,200);assert.equal(reads,1);row.scan_status="clean";
 const legacy=await call("/api/redeem",{token:oldToken,slug:"old"});assert.equal(legacy.status,200);assert.deepEqual(new Uint8Array(await legacy.arrayBuffer()),bytes);
 assert.equal((await call("/admin/share/api/revoke",{id:item.id},session)).status,200);assert.equal((await call("/api/redeem",{token,slug:"canonical"})).status,404);
 assert.equal((await call("/api/redeem",{token:oldToken,slug:"old"})).status,200);
});
