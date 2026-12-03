import {test} from "node:test";
import assert from "node:assert/strict";
import {webcrypto} from "node:crypto";
import worker,{ShareVault} from "../src/adapter.mjs";
import {verifyOperator} from "../src/auth.mjs";
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const base="https://qa.example",issuer="https://example.cloudflareaccess.com",aud="test-audience",sub="test-owner",email="owner@example.invalid";
const pair=await crypto.subtle.generateKey({name:"RSASSA-PKCS1-v1_5",modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:"SHA-256"},true,["sign","verify"]);
const jwk={...await crypto.subtle.exportKey("jwk",pair.publicKey),kid:"test-key"};
const b64=b=>Buffer.from(b).toString("base64url"),json=o=>b64(JSON.stringify(o));
async function jwt(extra={},headExtra={}){
 const now=Math.floor(Date.now()/1000),data=json({alg:"RS256",kid:jwk.kid,...headExtra})+"."+json({iss:issuer,aud:[aud],sub,email,iat:now,exp:now+600,...extra});
 return data+"."+b64(new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5",pair.privateKey,new TextEncoder().encode(data))));
}
class Store{
 data=new Map();queue=Promise.resolve();alarmAt=null;
 async get(k){return structuredClone(this.data.get(k));}
 async put(k,v){this.data.set(k,structuredClone(v));}
 async delete(k){this.data.delete(k);}
 async getAlarm(){return this.alarmAt;}
 async setAlarm(t){this.alarmAt=t;}
 transaction(fn){const p=this.queue.then(async()=>{const old=structuredClone(this.data);try{return await fn(this);}catch(e){this.data=old;throw e;}});this.queue=p.catch(()=>{});return p;}
}
const fixture=new TextEncoder().encode("%PDF-1.4\nfixture only\n%%EOF\n");
function harness(enabled=true){
 const env={SHARE_ENABLED:String(enabled),SHARE_ORIGIN:base,ACCESS_ISSUER:issuer,ACCESS_AUD:aud,SHARE_MODE:"own",ACCESS_EMAIL:email,ACCESS_SUB:sub,ACCESS_JWKS:JSON.stringify({keys:[jwk]})};
 const storage=new Store(),vault=new ShareVault({storage},env);env.SHARE_VAULT={idFromName:n=>n,get:()=>vault};
 const call=(path,{assertion,body={},origin=base,extra={},raw=false}={})=>worker.fetch(new Request(base+path,{method:"POST",headers:{Origin:origin,"Content-Type":raw?"application/pdf":"application/json",...(assertion?{"Cf-Access-Jwt-Assertion":assertion}:{}),...extra},body:raw?body:JSON.stringify(body)}),env);
 return {env,storage,vault,call};
}
const upload={raw:true,body:fixture,extra:{"X-Own-Document":"true","X-Filename":"CV.pdf","X-Document-Slug":"cv-marketing","X-Expiry-Days":"1"}};
test("Access signature, owner, audience, issuer, algorithm and expiry",async()=>{
 const h=harness();const req=t=>new Request(base,{headers:{"Cf-Access-Jwt-Assertion":t}});
 assert.equal(await verifyOperator(req(await jwt()),h.env),true);
 for(const t of [await jwt({sub:"other"}),await jwt({email:"other@example.invalid"}),await jwt({aud:["other"]}),await jwt({iss:"https://evil.example"}),await jwt({exp:1}),await jwt({}, {alg:"none"}),await jwt({}, {kid:"other"})])assert.equal(await verifyOperator(req(t),h.env),false);
 const parts=(await jwt()).split(".");parts[2]=(parts[2][0]==="A"?"B":"A")+parts[2].slice(1);assert.equal(await verifyOperator(req(parts.join(".")),h.env),false);
});
test("disabled, missing assertion, foreign origin and unknown route fail closed",async()=>{
 const t=await jwt();assert.equal((await harness(false).call("/admin/share/api/list",{assertion:t})).status,503);
 const h=harness();assert.equal((await h.call("/admin/share/api/list")).status,403);assert.equal((await h.call("/admin/share/api/list",{assertion:t,origin:"https://evil.example"})).status,404);assert.equal((await h.call("/admin/share/api/list?x=1",{assertion:t})).status,404);
});
test("authorized create, recipient without operator assertion, rotate, revoke",async()=>{
 const h=harness(),assertion=await jwt(),r=await h.call("/admin/share/api/create",{...upload,assertion});assert.equal(r.status,201);
 const d=await r.json(),u=new URL(d.link),token=u.hash.slice(3);assert.match(token,/^[a-f0-9]{64}$/);assert.equal(u.pathname,"/descargar/cv-marketing");assert.ok(h.storage.alarmAt);assert.ok(!JSON.stringify(h.storage.data.get("state")).includes(token));
 const get=await h.call("/api/redeem",{body:{token,slug:"cv-marketing"}});assert.equal(get.status,200);assert.equal(get.headers.get("Content-Type"),"application/pdf");assert.deepEqual(new Uint8Array(await get.arrayBuffer()),fixture);
 assert.equal((await h.call("/api/redeem",{body:{token,slug:"wrong"}})).status,404);
 const rotate=await (await h.call("/admin/share/api/rotate",{assertion,body:{id:d.item.id,slug:"cv-growth"}})).json();assert.equal(rotate.item.requests,1);assert.equal((await h.call("/api/redeem",{body:{token,slug:"cv-marketing"}})).status,404);
 assert.equal((await h.call("/admin/share/api/revoke",{assertion,body:{id:d.item.id}})).status,200);assert.equal((await h.call("/api/redeem",{body:{token:new URL(rotate.link).hash.slice(3),slug:"cv-growth"}})).status,404);
});
test("bounded upload and body validation",async()=>{
 const h=harness(),assertion=await jwt();assert.equal((await h.call("/admin/share/api/create",{...upload,assertion,body:new Uint8Array(5*1048576+1)})).status,400);
 assert.equal((await h.call("/admin/share/api/create",{...upload,assertion,extra:{...upload.extra,"X-Own-Document":"false"}})).status,400);
 assert.equal((await h.call("/admin/share/api/list",{assertion,body:{x:"a".repeat(2000)}})).status,400);
});
test("global public burst guard and alarm cleanup",async()=>{
 const h=harness(),assertion=await jwt();await h.call("/admin/share/api/create",{...upload,assertion});
 for(let i=0;i<30;i++)assert.equal((await h.call("/api/redeem",{body:{token:"0".repeat(64),slug:"cv-marketing"}})).status,404);
 assert.equal((await h.call("/api/redeem",{body:{token:"0".repeat(64),slug:"cv-marketing"}})).status,429);
 const state=h.storage.data.get("state");state.items[0].expires=Date.now()-1;await h.vault.alarm();assert.equal(h.storage.data.get("state").items.length,0);assert.ok(![...h.storage.data.keys()].some(k=>k.startsWith("pdf:")));
});

test("reviewed key set rotation, exact owner and synthetic upload mode",async()=>{
 const h=harness(),assertion=await jwt(),req=new Request(base,{headers:{"Cf-Access-Jwt-Assertion":assertion}});
 h.env.ACCESS_JWKS=JSON.stringify({keys:[{...jwk,kid:"retiring"},jwk]});assert.equal(await verifyOperator(req,h.env),true);
 h.env.ACCESS_JWKS=JSON.stringify({keys:[jwk,jwk]});assert.equal(await verifyOperator(req,h.env),false);
 h.env.ACCESS_JWKS=JSON.stringify({keys:[jwk]});delete h.env.ACCESS_SUB;assert.equal(await verifyOperator(req,h.env),true);
 h.env.SHARE_MODE="synthetic";assert.equal((await h.call("/admin/share/api/create",{...upload,assertion})).status,400);assert.equal(h.storage.alarmAt,null);
 delete h.env.SHARE_MODE;assert.equal((await h.call("/admin/share/api/list",{assertion})).status,503);
 assert.equal((await h.call("/api/admin/list",{assertion})).status,503);
});
