import {test} from "node:test";
import assert from "node:assert/strict";
import {webcrypto} from "node:crypto";
import {createWorker,createEdgeGuard,ShareVault,fetchReference} from "../src/adapter.mjs";
import {verifyOperator,passwordOk,credentialTag,digest} from "../src/auth.mjs";
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const base="https://qa.example",key="a".repeat(64),prefix="/admin/share/api/";
class Store{
 data=new Map();queue=Promise.resolve();alarmAt=null;failPut=null;
 async get(k){return structuredClone(this.data.get(k));}async put(k,v){if(k===this.failPut)throw Error("injected write failure");this.data.set(k,structuredClone(v));}async delete(k){this.data.delete(k);}
 async getAlarm(){return this.alarmAt;}async setAlarm(t){this.alarmAt=t;}async deleteAlarm(){this.alarmAt=null;}
 transaction(fn){const p=this.queue.then(async()=>{const old=structuredClone(this.data),alarm=this.alarmAt;try{return await fn(this);}catch(e){this.data=old;this.alarmAt=alarm;throw e;}});this.queue=p.catch(()=>{});return p;}
}
const fixture=new TextEncoder().encode("%PDF-1.4\nfixture only\n%%EOF\n");
function harness(enabled=true,readReference){
 const env={SHARE_ENABLED:String(enabled),SHARE_ORIGIN:base,SHARE_MODE:"own",ADMIN_KEY:key};
 const storage=new Store(),vault=new ShareVault({storage},env,readReference),worker=createWorker(createEdgeGuard(()=>0));let calls=0;env.SHARE_VAULT={idFromName:n=>n,get:()=>({fetch:r=>{calls++;return vault.fetch(r);}})};env.ASSETS={fetch:async req=>new Response(new URL(req.url).pathname)};
 const call=(path,{session,body={},origin=base,extra={},raw=false}={})=>worker.fetch(new Request(base+path,{method:"POST",headers:{Origin:origin,"Content-Type":raw?"application/pdf":"application/json",...(session?{Cookie:session}:{}),...extra},body:raw?body:JSON.stringify(body)}),env);
 const login=async()=>{const r=await call(prefix+"login",{body:{key}});assert.equal(r.status,200);const c=r.headers.get("Set-Cookie");assert.match(c,/Secure; HttpOnly; SameSite=Strict; Max-Age=86400/);return c.split(";")[0];};
 return {env,storage,vault,call,login,worker,calls:()=>calls};
}
const upload={raw:true,body:fixture,extra:{"X-Own-Document":"true","X-Filename":"CV.pdf","X-Document-Slug":"cv-marketing","X-Expiry-Days":"1"}};
test("login denies wrong keys and foreign origins, internal routes inaccessible",async()=>{
 const h=harness();assert.equal((await h.call(prefix+"login",{body:{key:"b".repeat(64)}})).status,403);assert.equal(h.storage.data.size,0);
 assert.equal((await h.call(prefix+"login",{body:{key},origin:"https://evil.example"})).status,404);assert.equal((await h.call("/__session/start")).status,404);
 assert.equal((await h.call(prefix+"list")).status,403);const s=await h.login();assert.equal((await h.call(prefix+"list",{session:s})).status,200);
 assert.ok(!JSON.stringify([...h.storage.data]).includes(s.split("=")[1]));assert.ok(!JSON.stringify([...h.storage.data]).includes(key));
});
test("indefinite validity does not schedule a document alarm and finite expiry does",async()=>{
 const h=harness(),session=await h.login();
 const permanent=await h.call(prefix+"create",{...upload,session,extra:{...upload.extra,"X-Expiry-Days":"0"}});
 assert.equal(permanent.status,201);assert.equal((await permanent.json()).item.expires,null);
 const timed=await h.call(prefix+"create",{...upload,session,extra:{...upload.extra,"X-Expiry-Days":"30","X-Document-Slug":"cv-timed"}});
 assert.equal(timed.status,201);const item=(await timed.json()).item;
 assert.equal((await h.call(prefix+"logout",{session})).status,200);assert.equal(h.storage.alarmAt,item.expires);
 const next=await h.login();assert.equal((await h.call(prefix+"revoke",{session:next,body:{id:item.id}})).status,200);
 assert.equal((await h.call(prefix+"logout",{session:next})).status,200);assert.equal(h.storage.alarmAt,null);
 assert.equal(h.storage.data.get("state").items.length,1);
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
 assert.equal(r.status,201);assert.equal(h.storage.alarmAt,Math.min(h.storage.data.get("admin_session").expires,d.item.expires));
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

test("short password accepts up to twelve printable characters with uppercase and symbol",()=>{
 for(const p of ["Q?","Q?7","Qx?7","Qx!7a","Qx!7az","Q?12345678","Q?1234567890"])assert.equal(passwordOk(p),true);
 for(const p of ["","Q","?","Q?12345678901","qx!7az","Qxa7az","Qx 7az","Qx!7\n","éX!7"])assert.equal(passwordOk(p),false);
});
test("short password disables legacy login, locks globally and retains existing sessions",async()=>{
 const h=harness();const legacy=await h.login();h.env.ADMIN_PASSWORD="Qx!7az";
 assert.equal((await h.call(prefix+"list",{session:legacy})).status,403);
 assert.equal((await h.call(prefix+"login",{body:{key}})).status,403);
 const r=await h.call(prefix+"login",{body:{key:h.env.ADMIN_PASSWORD}});
 assert.equal(r.status,200);assert.match(r.headers.get("Set-Cookie"),/Max-Age=86400/);
 const session=r.headers.get("Set-Cookie").split(";")[0],record=h.storage.data.get("admin_session");
 assert.equal(record.keyHash,await credentialTag(h.env));assert.notEqual(record.keyHash,await digest(h.env.ADMIN_PASSWORD));
 for(let i=0;i<5;i++){
  const denied=await h.call(prefix+"login",{body:{key:"Zz!7az"},extra:{"CF-Connecting-IP":"192.0.2."+i}});
  assert.equal(denied.status,i===4?429:403);
 }
 const locked=await h.call(prefix+"login",{body:{key:h.env.ADMIN_PASSWORD},extra:{"CF-Connecting-IP":"198.51.100.3"}});
 assert.equal(locked.status,429);assert.ok(Number(locked.headers.get("Retry-After"))>0);
 assert.equal((await h.call(prefix+"list",{session})).status,200);
 assert.equal(h.storage.data.get("admin_login_guard").failures,5);
 h.storage.data.get("admin_login_guard").until=Date.now()-1;
 const resumed=await h.call(prefix+"login",{body:{key:h.env.ADMIN_PASSWORD}});assert.equal(resumed.status,200);
 assert.equal(h.storage.data.has("admin_login_guard"),false);
 const next=resumed.headers.get("Set-Cookie").split(";")[0];h.env.ADMIN_PASSWORD="Ny!8zx";
 assert.equal((await h.call(prefix+"list",{session:next})).status,403);
 assert.ok(!JSON.stringify([...h.storage.data]).includes("Qx!7az"));
});
test("invalid administrative secret blocks login and mutations, not recipient downloads",async()=>{
 const h=harness(),session=await h.login();
 const created=await h.call(prefix+"create",{...upload,session});assert.equal(created.status,201);
 const {link}=await created.json(),u=new URL(link);
 h.env.ADMIN_PASSWORD="abc";
 const root=await h.worker.fetch(new Request(base+"/"),h.env);assert.equal(root.status,302);assert.equal(root.headers.get("Location"),"/admin/share/");
 const page=await h.worker.fetch(new Request(base+"/admin/share/",{headers:{Cookie:session}}),h.env);
 assert.equal(page.status,200);assert.equal(await page.text(),"/ui/admin/login.html");
 const login=await h.call(prefix+"login",{body:{key}});assert.equal(login.status,503);assert.deepEqual(await login.json(),{status:"auth_unavailable"});
 assert.equal((await h.call(prefix+"list",{session})).status,503);
 assert.equal((await h.call(prefix+"create",{...upload,session})).status,503);
 const download=await h.call("/api/redeem",{body:{token:u.hash.slice(3),slug:"cv-marketing"}});
 assert.equal(download.status,200);assert.deepEqual(new Uint8Array(await download.arrayBuffer()),fixture);
 h.env.SHARE_ENABLED="false";assert.equal((await h.call("/api/redeem",{body:{token:u.hash.slice(3),slug:"cv-marketing"}})).status,503);
});
test("question mark and ten-character password work end to end",async()=>{
 const h=harness();h.env.ADMIN_PASSWORD="Q?12345678";
 assert.equal((await h.call(prefix+"login",{body:{key:"Q?12345678"}})).status,200);
 assert.equal((await h.call(prefix+"login",{body:{key:"Qx?7az"}})).status,403);
});

test("server bridge is gated, stores only references, verifies retrieved bytes and preserves legacy links",async()=>{
 const ref="fixture."+"b".repeat(64),secret="c".repeat(64),sha=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",fixture)),b=>b.toString(16).padStart(2,"0")).join("");let corrupt=false;
 const h=harness(true,async r=>{assert.equal(r,ref);return corrupt?new Uint8Array(fixture.length):fixture;});
 const payload={id:"1".repeat(32),filename:"CV.pdf",slug:"cv-reference",days:7,reference:ref,sha,size:fixture.length};
 const issue=(key,origin)=>h.worker.fetch(new Request(base+"/api/bridge/create",{method:"POST",headers:{"Content-Type":"application/json","X-CGA-Bridge-Key":key,...(origin?{Origin:origin}:{})},body:JSON.stringify(payload)}),h.env);
 assert.equal((await issue(secret)).status,403);h.env.SHARE_BRIDGE_KEY=secret;assert.equal((await issue(key)).status,403);assert.equal((await issue(secret,base)).status,403);
 const s=await h.login();const legacy=await h.call(prefix+"create",{...upload,session:s});assert.equal(legacy.status,201);const legacyToken=new URL((await legacy.json()).link).hash.slice(3);
 const issued=await issue(secret);assert.equal(issued.status,201);const d=await issued.json();assert(!JSON.stringify(d).includes(ref));assert.equal([...h.storage.data.keys()].filter(k=>k.startsWith("pdf:")).length,1);
 const token=new URL(d.link).hash.slice(3);const downloaded=await h.call("/api/redeem",{body:{token,slug:"cv-reference"}});assert.equal(downloaded.status,200);assert.deepEqual(new Uint8Array(await downloaded.arrayBuffer()),fixture);
 corrupt=true;assert.equal((await h.call("/api/redeem",{body:{token,slug:"cv-reference"}})).status,404);assert.equal(h.storage.data.get("state").items.find(x=>x.id===d.item.id).requests,2);
 h.env.SHARE_REFERENCE_ONLY="true";const listed=await (await h.call(prefix+"list",{session:s})).json();assert.equal(listed.referenceOnly,true);assert(!JSON.stringify(listed).includes(ref));assert.equal((await h.call(prefix+"create",{...upload,session:s})).status,403);assert.equal((await h.call("/api/redeem",{body:{token:legacyToken,slug:"cv-marketing"}})).status,200);
 await h.call(prefix+"revoke",{session:s,body:{id:d.item.id}});assert.equal((await h.call("/api/redeem",{body:{token,slug:"cv-reference"}})).status,404);
});

test("provider fetch uses compatible manual redirects and rejects every non-200 or redirected response",async()=>{
 const env={SHARE_BRIDGE_KEY:"c".repeat(64)},ref="synthetic.reference";
 let calls=0;
 const checked=response=>async(url,options)=>{
  calls++;assert.equal(url,"https://gprhevdotoykofrxbufv.supabase.co/functions/v1/portfolio-cv-portal");
  assert.equal(options.redirect,"manual");assert.equal(options.headers["Cache-Control"],"no-store");
  assert.equal(options.headers["X-CGA-Bridge-Key"],env.SHARE_BRIDGE_KEY);
  assert.equal(options.signal.aborted,false);assert.deepEqual(JSON.parse(options.body),{action:"share_read",reference:ref});
  return response;
 };
 for(const status of [201,206,301,302,303,307,308,403,503]){
  await assert.rejects(fetchReference(ref,env,checked(new Response(fixture,{status,headers:{"Content-Type":"application/pdf",Location:"https://untrusted.example"}}))),/reference unavailable/);
 }
 await assert.rejects(fetchReference(ref,env,checked(new Response(fixture,{headers:{"Content-Type":"text/plain"}}))),/reference unavailable/);
 const redirected=new Response(fixture,{headers:{"Content-Type":"application/pdf"}});Object.defineProperty(redirected,"redirected",{value:true});
 await assert.rejects(fetchReference(ref,env,checked(redirected)),/reference unavailable/);
 assert.deepEqual(await fetchReference(ref,env,checked(new Response(fixture,{headers:{"Content-Type":"application/pdf"}}))),fixture);
 assert.equal(calls,12);
});

test("CRM bridge management is owner-scoped, retains legacy, and hides tokens/references",async()=>{
 const secret="c".repeat(64),owner="00000000-0000-4000-8000-000000000001",other="00000000-0000-4000-8000-000000000002",file="00000000-0000-4000-8000-000000000021",id="1".repeat(32),sha=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",fixture)),b=>b.toString(16).padStart(2,"0")).join("");
 const ref=Buffer.from(JSON.stringify({v:1,scope:"cga-share-read",id,file,owner,sha,size:fixture.length,exp:Date.now()+86400000})).toString("base64url")+"."+"b".repeat(64);
 const h=harness(true,async()=>fixture);h.env.SHARE_BRIDGE_KEY=secret;
 const bridge=(action,body,credential=secret,origin)=>h.worker.fetch(new Request(base+"/api/bridge/"+action,{method:"POST",headers:{"Content-Type":"application/json","X-CGA-Bridge-Key":credential,...(origin?{Origin:origin}:{})},body:JSON.stringify(body)}),h.env);
 const s=await h.login(),legacy=await (await h.call(prefix+"create",{...upload,session:s})).json();
 const issue=await bridge("create",{id,filename:"QA.pdf",slug:"qa",days:1,reference:ref,sha,size:fixture.length});assert.equal(issue.status,201);
 const first=new URL((await issue.json()).link).hash.slice(3);
 assert.equal((await bridge("list",{owner},key)).status,403);assert.equal((await bridge("list",{owner},secret,base)).status,403);
 const list=await (await bridge("list",{owner})).json();assert.equal(list.items.length,1);assert.equal(list.items[0].file_id,file);assert.ok(!JSON.stringify(list).includes(ref));assert.ok(!JSON.stringify(list).includes(first));
 assert.deepEqual((await (await bridge("list",{owner:other})).json()).items,[]);
 assert.equal((await bridge("revoke",{owner:other,id})).status,404);assert.equal((await bridge("rotate",{owner:other,id,slug:"qa-other"})).status,404);
 assert.equal((await bridge("revoke",{owner,id:legacy.item.id})).status,404);
 assert.equal((await h.call("/api/redeem",{body:{token:first,slug:"qa"}})).status,200);
 const rotated=await bridge("rotate",{owner,id,slug:"qa"});assert.equal(rotated.status,200);const data=await rotated.json(),second=new URL(data.link).hash.slice(3);
 assert.notEqual(first,second);assert.equal(data.item.requests,1);assert.equal(data.item.expires,list.items[0].expires);
 assert.equal((await h.call("/api/redeem",{body:{token:first,slug:"qa"}})).status,404);
 assert.equal((await h.call("/api/redeem",{body:{token:second,slug:"qa"}})).status,200);
 assert.equal((await bridge("revoke",{owner,id})).status,200);
 assert.equal((await h.call("/api/redeem",{body:{token:second,slug:"qa"}})).status,404);
 assert.deepEqual((await (await bridge("list",{owner})).json()).items,[]);
 assert.equal((await (await h.call(prefix+"list",{session:s})).json()).items[0].id,legacy.item.id);
 assert.equal(h.storage.data.get("state").issues.length,2);
});

test("unique active names, rolling quota and exact signed expiry; no cross-file cleanup",async()=>{
 const secret="c".repeat(64),owner="00000000-0000-4000-8000-000000000001",other="00000000-0000-4000-8000-000000000002",file="00000000-0000-4000-8000-000000000021",file2="00000000-0000-4000-8000-000000000022",sha=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",fixture)),b=>b.toString(16).padStart(2,"0")).join("");
 const h=harness(true,async()=>fixture);h.env.SHARE_BRIDGE_KEY=secret;h.env.SHARE_REFERENCE_ONLY="true";
 const bridge=(action,body,credential=secret,origin)=>h.worker.fetch(new Request(base+"/api/bridge/"+action,{method:"POST",headers:{"Content-Type":"application/json","X-CGA-Bridge-Key":credential,...(origin?{Origin:origin}:{})},body:JSON.stringify(body)}),h.env);
 const exp=Date.now()+60000;
 const payload=(n,slug,source=file,actor=owner,end=exp)=>{
  const id=String(n).repeat(32),reference=Buffer.from(JSON.stringify({v:1,scope:"cga-share-read",id,file:source,owner:actor,sha,size:fixture.length,exp:end})).toString("base64url")+"."+"b".repeat(64);
  return {id,filename:"QA.pdf",slug,days:0,reference,sha,size:fixture.length};
 };
 const first=await bridge("create",payload(1,"reusable-name"));assert.equal(first.status,201);
 const issued=await first.json(),token=new URL(issued.link).hash.slice(3);assert.equal(issued.item.expires,exp);
 assert.equal((await bridge("create",payload(2,"reusable-name"))).status,409);
 const another=await bridge("create",payload(3,"another",file2,other,null));assert.equal(another.status,201);
 assert.equal((await bridge("rotate",{owner,id:issued.item.id,slug:"another"})).status,409);
 assert.equal((await bridge("revoke-file",{owner,file_id:file},key)).status,403);
 assert.equal((await bridge("revoke-file",{owner,file_id:file},secret,base)).status,403);
 assert.equal((await (await bridge("revoke-file",{owner:other,file_id:file})).json()).count,0);
 let state=await (await bridge("list",{owner})).json();assert.equal(state.quota.active,2);assert.equal(state.quota.issued,2);
 assert.equal((await (await bridge("revoke-file",{owner,file_id:file})).json()).count,1);
 assert.equal((await h.call("/api/redeem",{body:{token,slug:"reusable-name"}})).status,404);
 const second=await bridge("create",payload(4,"reusable-name"));assert.equal(second.status,201);
 const next=await second.json();assert.notEqual(next.link,issued.link);
 assert.equal((await h.call("/api/redeem",{body:{token,slug:"reusable-name"}})).status,404);
 h.storage.data.get("state").items.find(x=>x.id===next.item.id).expires=Date.now()-1;
 assert.equal((await bridge("create",payload(5,"reusable-name"))).status,201);
 const l=await (await bridge("list",{owner:other})).json();assert.equal(l.items.length,1);assert.equal(l.items[0].slug,"another");
 assert.equal(l.quota.issued,4);assert.equal(l.quota.active,2);
 const redir=await h.worker.fetch(new Request(base+"/admin/share"),h.env);assert.equal(redir.status,308);assert.equal(redir.headers.get("Location"),"/admin/share/");
});

test("clean public/protected URLs: explicit conversion, consent boundary, no token disclosure, preserved quotas",async()=>{
 const secret="c".repeat(64),owner="00000000-0000-4000-8000-000000000001",other="00000000-0000-4000-8000-000000000002",file="00000000-0000-4000-8000-000000000021",sha=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",fixture)),b=>b.toString(16).padStart(2,"0")).join("");
 const h=harness(true,async()=>fixture);h.env.SHARE_BRIDGE_KEY=secret;h.env.SHARE_REFERENCE_ONLY="true";
 const bridge=(action,body,credential=secret)=>h.worker.fetch(new Request(base+"/api/bridge/"+action,{method:"POST",headers:{"Content-Type":"application/json","X-CGA-Bridge-Key":credential},body:JSON.stringify(body)}),h.env);
 const payload=(n,slug,access)=>{const id=String(n).repeat(32),reference=Buffer.from(JSON.stringify({v:1,scope:"cga-share-read",id,file,owner,sha,size:fixture.length,exp:Date.now()+600000})).toString("base64url")+"."+"b".repeat(64);return {id,filename:"QA.pdf",slug,days:1,reference,sha,size:fixture.length,...(access?{access}:{})};};
 const info=slug=>h.call("/api/clean-info",{body:{slug}});
 const redeem=(slug,code=null)=>h.call("/api/clean-redeem",{body:{slug,code}});
 const legacy=await (await bridge("create",payload(1,"old-private"))).json(),old=new URL(legacy.link).hash.slice(3);
 assert.equal((await info("old-private")).status,404);assert.equal((await redeem("old-private")).status,404);
 assert.equal((await h.call("/api/redeem",{body:{slug:"old-private",token:old}})).status,200);
 const pub=await (await bridge("create",payload(2,"cv-marketing","public"))).json();
 assert.equal(pub.link,base+"/cv-marketing");assert.equal(pub.code,undefined);
 assert.equal((await h.worker.fetch(new Request(pub.link),h.env)).status,200);
 assert.deepEqual(await (await info("cv-marketing")).json(),{status:"ok",access:"public"});
 assert.equal(h.storage.data.get("state").items.find(x=>x.id===pub.item.id).requests,0);
 assert.deepEqual(new Uint8Array(await (await redeem("cv-marketing")).arrayBuffer()),fixture);
 const pro=await (await bridge("create",payload(3,"cv-protected","protected"))).json();assert.equal(pro.link,base+"/cv-protected");assert.match(pro.code,/^[a-f0-9]{32}$/);
 assert.equal((await redeem("cv-protected")).status,404);assert.equal((await redeem("cv-protected","0".repeat(32))).status,404);
 assert.equal((await redeem("cv-protected",pro.code)).status,200);assert.ok(!JSON.stringify([...h.storage.data]).includes(pro.code));
 const listed=await (await bridge("list",{owner})).json();assert.equal(listed.items.find(x=>x.id===pro.item.id).access,"protected");assert.ok(!JSON.stringify(listed).includes(pro.code));
 assert.equal((await bridge("rotate",{owner:other,id:legacy.item.id,slug:"converted",access:"public"})).status,404);
 const converted=await (await bridge("rotate",{owner,id:legacy.item.id,slug:"converted",access:"public"})).json();assert.equal(converted.link,base+"/converted");assert.equal(converted.item.requests,1);assert.equal(converted.item.expires,legacy.item.expires);
 assert.equal((await h.call("/api/redeem",{body:{slug:"old-private",token:old}})).status,404);assert.equal((await redeem("converted")).status,200);
 assert.equal((await bridge("rotate",{owner,id:pub.item.id,slug:"cv-marketing",access:"public"})).status,409);
 const rotated=await (await bridge("rotate",{owner,id:pro.item.id,slug:"cv-protected",access:"protected"})).json();assert.notEqual(rotated.code,pro.code);assert.equal((await redeem("cv-protected",pro.code)).status,404);assert.equal((await redeem("cv-protected",rotated.code)).status,200);
 assert.equal((await bridge("create",payload(4,"admin","public"))).status,400);
 assert.equal((await bridge("create",payload(4,"converted","public"))).status,409);
 assert.equal((await bridge("revoke",{owner,id:pub.item.id})).status,200);assert.equal((await redeem("cv-marketing")).status,404);
 const reuse=await bridge("create",payload(4,"cv-marketing","public"));assert.equal(reuse.status,201);
 assert.equal((await (await bridge("list",{owner})).json()).quota.issued,4);
 assert.equal((await h.call("/api/clean-redeem",{body:{slug:"converted",code:null},origin:"https://evil.example"})).status,404);
 h.storage.data.get("state").items.find(x=>x.id===converted.item.id).expires=Date.now()-1;
 assert.equal((await info("converted")).status,404);assert.equal((await redeem("converted")).status,404);
});
