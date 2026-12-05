import {test} from "node:test";
import assert from "node:assert/strict";
import {webcrypto,randomBytes} from "node:crypto";
import {createServer} from "node:http";
import {once} from "node:events";
import {pathToFileURL} from "node:url";
import {resolve} from "node:path";
import {createShareBridge} from "../supabase/functions/portfolio-cv-portal/document-share-bridge.mjs";
import {assignedSource} from "../supabase/functions/portfolio-cv-portal/library-access.mjs";
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const {ShareVault,createWorker,createEdgeGuard}=await import(pathToFileURL(resolve(process.env.CGA_SHARE_QA_ROOT,"cloudflare/mail-share-core/src/adapter.mjs")).href);
const origin="https://compartir.christianarleo.com",key=randomBytes(32).toString("hex"),bridgeKey=randomBytes(32).toString("hex"),referenceKey=randomBytes(32).toString("hex"),owner="00000000-0000-4000-8000-000000000001",file="00000000-0000-4000-8000-000000000021";
const bytes=new TextEncoder().encode("%PDF-1.4\nsynthetic document\n%%EOF\n");
const sha=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
class Store {
 data=new Map();queue=Promise.resolve();alarm=null;
 async get(k){return structuredClone(this.data.get(k));}async put(k,v){this.data.set(k,structuredClone(v));}async delete(k){this.data.delete(k);}
 async getAlarm(){return this.alarm;}async setAlarm(t){this.alarm=t;}async deleteAlarm(){this.alarm=null;}
 transaction(fn){const p=this.queue.then(async()=>{const old=structuredClone(this.data),alarm=this.alarm;try{return await fn(this);}catch(e){this.data=old;this.alarm=alarm;throw e;}});this.queue=p.catch(()=>{});return p;}
}
// Real loopback HTTP boundaries with ephemeral runtime keys, simulated provider storage.
async function listen(handler,t){
 const server=createServer(async(req,res)=>{try{
  const parts=[];for await(const chunk of req)parts.push(chunk);
  const request=new Request("http://127.0.0.1"+req.url,{method:req.method,headers:req.headers,body:Buffer.concat(parts)});
  const response=await handler(request);res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 }catch{res.writeHead(503);res.end();}});
 server.listen(0,"127.0.0.1");await once(server,"listening");t.after(()=>{server.closeAllConnections();server.close();});
 return "http://127.0.0.1:"+server.address().port;
}
test("real bridge + real Worker/core over loopback HTTP: one PDF, legacy compatibility, scan revalidation, revocation",async t=>{
 const row={id:file,user_id:owner,name:"CV.pdf",mime:"application/pdf",size:bytes.length,sha,scan_sha:sha,scan_status:"clean",library_kind:"general",library_archived:false};
 let reads=0;const db={auth:{getUser:async token=>token==="fixture"?{data:{user:{id:owner,email:"owner@example.invalid"}}}:{error:true}},from(table){const filters={};const q={select(){return q},eq(k,v){filters[k]=v;return q},async maybeSingle(){return {data:table==="portfolio_cv_admins"?{user_id:owner,approved_email:"owner@example.invalid"}:filters.id===file&&filters.user_id===owner?{...row}:null}}};return q;},storage:{from(bucket){assert.equal(bucket,"cga-mail-files");return {download:async path=>{assert.equal(path,owner+"/"+file);reads++;return {data:new Blob([bytes])}}};}}};
 const storage=new Store(),env={SHARE_ENABLED:"true",SHARE_ORIGIN:origin,SHARE_MODE:"own",ADMIN_KEY:key,SHARE_BRIDGE_KEY:bridgeKey};
 const worker=createWorker(createEdgeGuard(()=>0));
 const workerHTTP=await listen(async req=>{
  const path=new URL(req.url).pathname;if(!["/api/bridge/create","/api/bridge/list","/api/bridge/rotate","/api/bridge/revoke"].includes(path))return new Response(null,{status:404});
  const headers=new Headers(req.headers);headers.delete("host");headers.delete("content-length");
  return worker.fetch(new Request(origin+path,{method:"POST",headers,body:await req.arrayBuffer()}),env);
 },t);
 let now=Date.now();const bridge=createShareBridge({db,bridgeKey,referenceKey,clock:()=>now,fetcher:(url,opts)=>{const path=new URL(url).pathname;assert.equal(new URL(url).origin,origin);assert.match(path,/^\/api\/bridge\/(create|list|rotate|revoke)$/);return fetch(workerHTTP+path,opts);}});
 const bridgeHTTP=await listen(async req=>{
  if(new URL(req.url).pathname!=="/share-read")return new Response(null,{status:404});
  const r=await bridge(req,await req.json());return r.bytes?new Response(r.bytes,{status:200,headers:{"Content-Type":"application/pdf"}}):Response.json(r.body,{status:r.status});
 },t);
 const vault=new ShareVault({storage},env,async reference=>{const r=await fetch(bridgeHTTP+"/share-read",{method:"POST",headers:{"Content-Type":"application/json","X-CGA-Bridge-Key":bridgeKey},body:JSON.stringify({action:"share_read",reference})});if(!r.ok)throw Error("denied");return new Uint8Array(await r.arrayBuffer());});
 const denied=await fetch(bridgeHTTP+"/share-read",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"share_read",reference:"invalid"})});assert.equal(denied.status,403);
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
 const adminReq=()=>new Request("https://example.invalid",{method:"POST",headers:{Authorization:"Bearer fixture"}});
 assert.equal((await bridge(new Request("https://example.invalid",{method:"POST"}),{action:"share_list"})).status,403);
 assert.equal((await bridge(adminReq(),{action:"share_list",owner:"other"})).status,400);
 const list=await bridge(adminReq(),{action:"share_list"});assert.equal(list.status,200);assert.equal(list.body.items.length,1);assert.equal(list.body.items[0].id,item.id);assert.equal(list.body.items[0].file_id,file);assert.equal(list.body.items[0].requests,2);assert.ok(!JSON.stringify(list.body).includes(token));assert.ok(!JSON.stringify(list.body).includes(item.reference));
 assert.equal((await bridge(adminReq(),{action:"share_revoke",id:state.items.find(x=>x.slug==="old").id})).status,404);
 const rotation=await bridge(adminReq(),{action:"share_rotate",id:item.id,slug:"canonical-rotated"});assert.equal(rotation.status,200);
 const rotatedToken=new URL(rotation.body.link).hash.slice(3);assert.notEqual(rotatedToken,token);
 assert.equal((await call("/api/redeem",{token,slug:"canonical"})).status,404);
 assert.deepEqual(new Uint8Array(await (await call("/api/redeem",{token:rotatedToken,slug:"canonical-rotated"})).arrayBuffer()),bytes);
 assert.equal((await bridge(adminReq(),{action:"share_revoke",id:item.id})).status,200);
 assert.equal((await call("/api/redeem",{token:rotatedToken,slug:"canonical-rotated"})).status,404);
 assert.deepEqual((await bridge(adminReq(),{action:"share_list"})).body.items,[]);
 assert.equal((await call("/api/redeem",{token:oldToken,slug:"old"})).status,200);
 const deadline=Date.now()+3600000;row.library_kind="otro";row.library_expires_at=new Date(deadline).toISOString();
 assert.equal((await bridge(adminReq(),{action:"share_issue",file_id:file,slug:"temporary",days:30})).status,400);
 const temporary=await bridge(adminReq(),{action:"share_issue",file_id:file,slug:"temporary",days:0});assert.equal(temporary.status,200);
 const tempToken=new URL(temporary.body.link).hash.slice(3),tempItem=storage.data.get("state").items.find(x=>x.slug==="temporary");
 assert.equal(tempItem.expires,deadline);
 assert.equal((await bridge(adminReq(),{action:"share_issue",file_id:file,slug:"temporary",days:0})).status,409);
 assert.equal((await call("/api/redeem",{token:tempToken,slug:"temporary"})).status,200);
 now=deadline+1;
 assert.notEqual((await call("/api/redeem",{token:tempToken,slug:"temporary"})).status,200);
 assert.equal((await bridge(adminReq(),{action:"share_issue",file_id:file,slug:"after-expiry",days:0})).status,403);
 assert.equal((await bridge(adminReq(),{action:"share_revoke",id:tempItem.id})).status,200);
 row.library_expires_at=null;
 const reused=await bridge(adminReq(),{action:"share_issue",file_id:file,slug:"temporary",days:0});assert.equal(reused.status,200);
 assert.equal((await call("/api/redeem",{token:tempToken,slug:"temporary"})).status,404);
 const quota=(await bridge(adminReq(),{action:"share_list"})).body.quota;
 assert.equal(quota.active,2);assert.equal(quota.issued,4);

 const reusedItem=storage.data.get("state").items.find(x=>x.slug==="temporary");
 const clean=await bridge(adminReq(),{action:"share_rotate",id:reusedItem.id,slug:"cv-clean",access:"public"});
 assert.equal(clean.status,200);assert.equal(clean.body.link,origin+"/cv-clean");assert.equal(clean.body.access,"public");assert.equal(clean.body.code,undefined);
 assert.equal((await call("/api/clean-info",{slug:"cv-clean"})).status,200);
 assert.deepEqual(new Uint8Array(await (await call("/api/clean-redeem",{slug:"cv-clean",code:null})).arrayBuffer()),bytes);
 const protectedResult=await bridge(adminReq(),{action:"share_rotate",id:reusedItem.id,slug:"cv-protected",access:"protected"});
 assert.equal(protectedResult.status,200);assert.equal(protectedResult.body.link,origin+"/cv-protected");assert.match(protectedResult.body.code,/^[a-f0-9]{32}$/);
 assert.equal((await call("/api/clean-redeem",{slug:"cv-clean",code:null})).status,404);
 assert.equal((await call("/api/clean-redeem",{slug:"cv-protected",code:null})).status,404);
 assert.deepEqual(new Uint8Array(await (await call("/api/clean-redeem",{slug:"cv-protected",code:protectedResult.body.code})).arrayBuffer()),bytes);
 const listed=await bridge(adminReq(),{action:"share_list"});assert.equal(listed.status,200);assert.equal(listed.body.items[0].access,"protected");assert.ok(!JSON.stringify(listed.body).includes(protectedResult.body.code));
 assert.equal(listed.body.quota.issued,4);
 assert.equal((await bridge(adminReq(),{action:"share_revoke",id:reusedItem.id})).status,200);
 assert.equal((await call("/api/clean-redeem",{slug:"cv-protected",code:protectedResult.body.code})).status,404);
 const finite=await bridge(adminReq(),{action:"share_issue",file_id:file,slug:"finite-clean",days:7,access:"public"});
 assert.equal(finite.status,200);
 const stateFinite=storage.data.get("state");const finiteGrant=stateFinite.items.find(x=>x.slug==="finite-clean");assert.ok(finiteGrant.expires);finiteGrant.requests=11;storage.data.set("state",stateFinite);
 const finiteList=await bridge(adminReq(),{action:"share_list"});assert.equal(finiteList.status,200);assert.equal(finiteList.body.items.find(x=>x.slug==="finite-clean").downloadLimit,null);
 assert.equal((await call("/api/clean-redeem",{slug:"finite-clean",code:null})).status,200);


});
