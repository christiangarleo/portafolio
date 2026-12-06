import {test} from "node:test";
import assert from "node:assert/strict";
import {webcrypto} from "node:crypto";
import {createWorker,createEdgeGuard,ShareVault} from "../src/adapter.mjs";
import {verifyOperator} from "../src/auth.mjs";
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const base="https://qa.example",key="a".repeat(64),prefix="/admin/share/api/";
class Store{
 data=new Map();queue=Promise.resolve();alarmAt=null;failPut=null;
 async get(k){return structuredClone(this.data.get(k));}async put(k,v){if(k===this.failPut)throw Error("injected write failure");this.data.set(k,structuredClone(v));}async delete(k){this.data.delete(k);}
 async getAlarm(){return this.alarmAt;}async setAlarm(t){this.alarmAt=t;}async deleteAlarm(){this.alarmAt=null;}
 transaction(fn){const p=this.queue.then(async()=>{const old=structuredClone(this.data),alarm=this.alarmAt;try{return await fn(this);}catch(e){this.data=old;this.alarmAt=alarm;throw e;}});this.queue=p.catch(()=>{});return p;}
}
const fixture=new TextEncoder().encode("%PDF-1.4\nfixture only\n%%EOF\n");
function harness(enabled=true){
 const env={SHARE_ENABLED:String(enabled),SHARE_ORIGIN:base,SHARE_MODE:"own",ADMIN_KEY:key};
 const storage=new Store(),vault=new ShareVault({storage},env),worker=createWorker(createEdgeGuard(()=>0));let calls=0;env.SHARE_VAULT={idFromName:n=>n,get:()=>({fetch:r=>{calls++;return vault.fetch(r);}})};env.ASSETS={fetch:async req=>new Response(new URL(req.url).pathname)};
 const call=(path,{session,body={},origin=base,extra={},raw=false}={})=>worker.fetch(new Request(base+path,{method:"POST",headers:{Origin:origin,"Content-Type":raw?"application/pdf":"application/json",...(session?{Cookie:session}:{}),...extra},body:raw?body:JSON.stringify(body)}),env);
 const login=async()=>{const r=await call(prefix+"login",{body:{key}});assert.equal(r.status,200);const c=r.headers.get("Set-Cookie");assert.match(c,/Secure; HttpOnly; SameSite=Strict; Max-Age=900/);return c.split(";")[0];};
 return {env,storage,vault,call,login,worker,calls:()=>calls};
}
const upload={raw:true,body:fixture,extra:{"X-Own-Document":"true","X-Filename":"CV.pdf","X-Document-Slug":"cv-marketing","X-Expiry-Days":"1"}};
test("login denies wrong keys and foreign origins, internal routes inaccessible",async()=>{
 const h=harness();assert.equal((await h.call(prefix+"login",{body:{key:"b".repeat(64)}})).status,403);assert.equal(h.storage.data.size,0);
 assert.equal((await h.call(prefix+"login",{body:{key},origin:"https://evil.example"})).status,404);assert.equal((await h.call("/__session/start")).status,404);
 assert.equal((await h.call(prefix+"list")).status,403);const s=await h.login();assert.equal((await h.call(prefix+"list",{session:s})).status,200);
 assert.ok(!JSON.stringify([...h.storage.data]).includes(s.split("=")[1]));assert.ok(!JSON.stringify([...h.storage.data]).includes(key));
});
test("session expiry, rotation, logout and new login invalidate older sessions",async()=>{
 const h=harness(),s=await h.login(),s2=await h.login();assert.equal((await h.call(prefix+"list",{session:s})).status,403);
 assert.equal((await h.call(prefix+"list",{session:s2+"; "+s2})).status,403);
 const r=await h.call(prefix+"logout",{session:s2});assert.equal(r.status,200);assert.match(r.headers.get("Set-Cookie"),/Max-Age=0/);assert.equal((await h.call(prefix+"list",{session:s2})).status,403);
 const s3=await h.login();h.storage.data.get("admin_session").expires=Date.now()-1;assert.equal((await h.call(prefix+"list",{session:s3})).status,403);
 const s4=await h.login();h.env.ADMIN_KEY="b".repeat(64);assert.equal((await h.call(prefix+"list",{session:s4})).status,403);
});
test("disabled, origin and unknown routes fail closed",async()=>{const h=harness(false);assert.equal((await h.call(prefix+"login",{body:{key}})).status,503);h.env.SHARE_ENABLED="true";const s=await h.login();assert.equal((await h.call(prefix+"list",{session:s,origin:"https://evil.example"})).status,404);assert.equal((await h.call(prefix+"list?x=1",{session:s})).status,404);delete h.env.ADMIN_KEY;assert.equal((await h.call(prefix+"list",{session:s})).status,503);});
test("authorized create, recipient without session, rotate, revoke",async()=>{
 const h=harness(),session=await h.login(),r=await h.call(prefix+"create",{...upload,session});assert.equal(r.status,201);
 const d=await r.json(),u=new URL(d.link),token=u.hash.slice(3);assert.match(token,/^[a-f0-9]{64}$/);assert.equal(u.pathname,"/descargar/cv-marketing");assert.ok(h.storage.alarmAt);assert.ok(!JSON.stringify(h.storage.data.get("state")).includes(token));
 const get=await h.call("/api/redeem",{body:{token,slug:"cv-marketing"}});assert.equal(get.status,200);assert.deepEqual(new Uint8Array(await get.arrayBuffer()),fixture);
 assert.equal((await h.call("/api/redeem",{body:{token,slug:"wrong"}})).status,404);
 const rotate=await (await h.call(prefix+"rotate",{session,body:{id:d.item.id,slug:"cv-growth"}})).json();assert.equal(rotate.item.requests,1);assert.equal((await h.call("/api/redeem",{body:{token,slug:"cv-marketing"}})).status,404);
 assert.equal((await h.call(prefix+"revoke",{session,body:{id:d.item.id}})).status,200);assert.equal((await h.call("/api/redeem",{body:{token:new URL(rotate.link).hash.slice(3),slug:"cv-growth"}})).status,404);
});
test("bounded upload and synthetic mode rejects arbitrary bytes",async()=>{const h=harness(),session=await h.login();assert.equal((await h.call(prefix+"create",{...upload,session,body:new Uint8Array(5*1048576+1)})).status,400);assert.equal((await h.call(prefix+"create",{...upload,session,extra:{...upload.extra,"X-Own-Document":"false"}})).status,400);assert.equal((await h.call(prefix+"list",{session,body:{x:"a".repeat(2000)}})).status,400);const due=h.storage.alarmAt;h.env.SHARE_MODE="synthetic";assert.equal((await h.call(prefix+"create",{...upload,session})).status,400);assert.equal(h.storage.alarmAt,due);assert.equal(h.storage.data.get("state"),undefined);});
test("public burst guard and alarm cleanup",async()=>{const h=harness(),session=await h.login();await h.call(prefix+"create",{...upload,session});for(let i=0;i<30;i++)assert.equal((await h.call("/api/redeem",{body:{token:"0".repeat(64),slug:"cv-marketing"}})).status,404);assert.equal((await h.call("/api/redeem",{body:{token:"0".repeat(64),slug:"cv-marketing"}})).status,429);h.storage.data.get("state").items[0].expires=Date.now()-1;await h.vault.alarm();assert.equal(h.storage.data.get("state").items.length,0);assert.ok(![...h.storage.data.keys()].some(k=>k.startsWith("pdf:")));});

test("edge rejects malformed redemption and unauthenticated administration before durable calls",async()=>{
 const h=harness();
 assert.equal((await h.worker.fetch(new Request(base+"/admin/share/"),h.env)).status,200);
 assert.equal(h.calls(),0);
 assert.equal((await h.call(prefix+"list")).status,403);
 assert.equal((await h.call("/api/redeem",{body:{token:"bad",slug:"cv"}})).status,404);
 assert.equal((await h.call("/api/redeem",{body:{token:"a".repeat(1025),slug:"cv"}})).status,400);
 for(let i=0;i<8;i++)assert.equal((await h.call(prefix+"login",{body:{key:"b".repeat(64)}})).status,403);
 assert.equal((await h.call(prefix+"login",{body:{key}})).status,429);
 assert.equal(h.calls(),0);
});
test("edge limiter per IP, aggregate cap and minute reset",()=>{
 let now=0;const guard=createEdgeGuard(()=>now),req=i=>new Request(base,{headers:{"CF-Connecting-IP":"192.0.2."+i}});
 for(let i=0;i<8;i++)assert.equal(guard(req(1),"login"),true);
 assert.equal(guard(req(1),"login"),false);
 assert.equal(guard(req(2),"login"),true);
 now=60000;assert.equal(guard(req(1),"login"),true);
 for(let i=1;i<61;i++)assert.equal(guard(req(i),"redeem"),true);
 for(let i=1;i<61;i++)assert.equal(guard(req(i),"redeem"),true);
 assert.equal(guard(req(61),"redeem"),false);
 now+=60000;assert.equal(guard(req(61),"redeem"),true);
});
test("expiry schedule follows earliest live session or document; logout and revoke stop idle alarm",async()=>{
 const h=harness(),session=await h.login();
 assert.equal(h.storage.alarmAt,h.storage.data.get("admin_session").expires);
 const r=await h.call(prefix+"create",{...upload,session}),d=await r.json();
 assert.equal(r.status,201);assert.ok(h.storage.alarmAt<d.item.expires);
 assert.equal((await h.call(prefix+"logout",{session})).status,200);
 assert.equal(h.storage.alarmAt,d.item.expires);
 const s2=await h.login();assert.equal((await h.call(prefix+"revoke",{session:s2,body:{id:d.item.id}})).status,200);
 assert.equal((await h.call(prefix+"logout",{session:s2})).status,200);
 assert.equal(h.storage.alarmAt,null);
 assert.equal(h.storage.data.get("state").issues.length,1,"revocation must not reset daily quota");
});
test("alarm cleans expired docs and sessions with gate disabled; failed cleanup retains retry",async()=>{
 const h=harness(),session=await h.login();await h.call(prefix+"create",{...upload,session});
 h.storage.data.get("state").items[0].expires=Date.now()-1;
 h.storage.data.get("admin_session").expires=Date.now()-1;
 h.storage.alarmAt=null;h.env.SHARE_ENABLED="false";h.storage.failPut="state";
 await assert.rejects(h.vault.alarm());assert.ok(h.storage.alarmAt>Date.now());
 assert.equal(h.storage.data.get("state").items.length,1);
 h.storage.failPut=null;await h.vault.alarm();assert.equal(h.storage.alarmAt,null);
 assert.equal(h.storage.data.get("state").items.length,0);
 assert.equal(h.storage.data.has("admin_session"),false);
 assert.equal([...h.storage.data.keys()].some(k=>k.startsWith("pdf:")),false);
 assert.equal(h.storage.data.get("state").issues.length,1);
});

test("declared oversized uploads rejected before Durable Object forwarding",async()=>{
 const h=harness(),session=await h.login(),before=h.calls();
 assert.equal((await h.call(prefix+"create",{...upload,session,extra:{...upload.extra,"Content-Length":String(5*1048576+1)}})).status,400);
 assert.equal(h.calls(),before);
});
