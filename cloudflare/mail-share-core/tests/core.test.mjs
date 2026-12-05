import {test} from "node:test";
import * as core from "../src/core.mjs";
function makeTests(core){
 const {ShareCore,POLICY,pdfShape}=core;
 const assert=(v,msg="assertion")=>{if(!v)throw Error(msg);};
 const clone=v=>v===undefined?undefined:v instanceof Uint8Array?v.slice():JSON.parse(JSON.stringify(v));
 class Store {
  constructor(){this.data=new Map();this.q=Promise.resolve();this.failAt=null;this.writes=0;}
  transaction(fn){const task=this.q.then(async()=>{const copy=new Map([...this.data].map(([k,v])=>[k,clone(v)]));const tx={get:async k=>clone(copy.get(k)),put:async(k,v)=>{if(this.failAt===k)throw Error("injected failure");copy.set(k,clone(v));this.writes++;},delete:async k=>copy.delete(k)};const out=await fn(tx);this.data=copy;return out;});this.q=task.catch(()=>{});return task;}
 }
 function fixture(size=80){const b=new Uint8Array(size);b.fill(32);const head="%PDF-1.4\n",tail="\n%%EOF\n";for(let i=0;i<head.length;i++)b[i]=head.charCodeAt(i);for(let i=0;i<tail.length;i++)b[size-tail.length+i]=tail.charCodeAt(i);return b;}
 const now=100*POLICY.dayMs,id=n=>n.toString(16).padStart(32,"0"),hash=n=>n.toString(16).padStart(64,"0");
 const input=(n,extra={})=>({id:id(n),hash:hash(n),filename:"CV-Marketing.pdf",slug:n===1?"cv-marketing":"cv-marketing-"+n,days:1,own:true,bytes:fixture(),now,...extra});
 const harness=()=>{const storage=new Store();return {storage,service:new ShareCore(storage)};};
 return [
 ["validates own-document declaration, slug, filename, size and PDF envelope",async()=>{const {service:s}=harness();for(const extra of [{own:false},{slug:"../x"},{filename:"a/b.pdf"},{days:2},{bytes:new Uint8Array(100)},{bytes:fixture(POLICY.maxBytes+1)},{hash:"x"}])assert((await s.create(input(1,extra))).status==="invalid");assert(pdfShape(fixture()));}],
 ["5 MiB survives exact chunk roundtrip; private metadata excludes hashes",async()=>{const {storage,service:s}=harness();const b=fixture(POLICY.maxBytes);b[65535]=42;b[65536]=43;const r=await s.create(input(1,{bytes:b}));assert(r.status==="ready"&&!JSON.stringify(r).includes(hash(1)));assert([...storage.data.keys()].filter(k=>k.startsWith("pdf:")).length===80);const d=await s.redeem({hash:hash(1),slug:"cv-marketing",now});assert(d.status==="ready"&&d.bytes.length===b.length&&d.bytes.every((x,i)=>x===b[i]));}],
 ["twenty live slots and twenty rolling daily issuances, including concurrent creates",async()=>{const {service:s}=harness();const results=await Promise.all(Array.from({length:21},(_,i)=>s.create(input(i+1))));assert(results.filter(r=>r.status==="ready").length===20);await s.revoke({id:id(1),now});assert((await s.create(input(22))).status==="limit");assert((await s.create(input(22,{now:now+POLICY.dayMs}))).status==="ready");}],
 ["token and slug required, guesses do not write",async()=>{const {storage,service:s}=harness();await s.create(input(1));const writes=storage.writes;assert((await s.redeem({hash:hash(2),slug:"cv-marketing",now})).status==="unavailable");assert((await s.redeem({hash:hash(1),slug:"other",now})).status==="unavailable");assert(storage.writes===writes);}],
 ["atomic download limit under concurrent attempts",async()=>{const {service:s}=harness();await s.create(input(1));const r=await Promise.all(Array.from({length:12},()=>s.redeem({hash:hash(1),slug:"cv-marketing",now})));assert(r.filter(x=>x.status==="ready").length===10);}],
 ["rotation invalidates old token, preserves requests, expiry and issuance budget",async()=>{const {service:s}=harness();const initial=await s.create(input(1));await s.redeem({hash:hash(1),slug:"cv-marketing",now});const r=await s.rotate({id:id(1),hash:hash(9),slug:"cv-growth",now});assert(r.item.requests===1&&r.item.expires===initial.item.expires);assert((await s.redeem({hash:hash(1),slug:"cv-marketing",now})).status==="unavailable");assert((await s.redeem({hash:hash(9),slug:"cv-growth",now})).status==="ready");}],
 ["expiry denies immediately and cleanup removes chunks",async()=>{const {service:s,storage}=harness();await s.create(input(1));assert((await s.redeem({hash:hash(1),slug:"cv-marketing",now:now+POLICY.dayMs})).status==="unavailable");await s.cleanup(now+POLICY.dayMs);assert(![...storage.data.keys()].some(k=>k.startsWith("pdf:")));}],
 ["extended validity expires at exact 15 and 30 day boundaries",async()=>{for(const days of [15,30]){const {service:s,storage}=harness();const r=await s.create(input(1,{days}));assert(r.status==="ready"&&r.item.expires===now+days*POLICY.dayMs);assert((await s.redeem({hash:hash(1),slug:"cv-marketing",now:r.item.expires-1})).status==="ready");assert((await s.redeem({hash:hash(1),slug:"cv-marketing",now:r.item.expires})).status==="unavailable");await s.cleanup(r.item.expires);assert(![...storage.data.keys()].some(k=>k.startsWith("pdf:")));}}],
 ["indefinite validity survives cleanup, preserves limits and rotates/revokes",async()=>{const {service:s,storage}=harness();const r=await s.create(input(1,{days:0}));assert(r.status==="ready"&&r.item.expires===null);const later=now+365*POLICY.dayMs;const l=await s.cleanup(later);assert(l.items.length===1&&l.items[0].expires===null);const rot=await s.rotate({id:id(1),hash:hash(9),slug:"cv-growth",now:later});assert(rot.item.expires===null);for(let i=0;i<10;i++)assert((await s.redeem({hash:hash(9),slug:"cv-growth",now:later})).status==="ready");assert((await s.redeem({hash:hash(9),slug:"cv-growth",now:later})).status==="unavailable");assert((await s.revoke({id:id(1),now:later})).status==="revoked");assert(![...storage.data.keys()].some(k=>k.startsWith("pdf:")));}],
 ["revoke deletes chunks and invalidates token",async()=>{const {service:s,storage}=harness();await s.create(input(1));assert((await s.revoke({id:id(1),now})).status==="revoked");assert(![...storage.data.keys()].some(k=>k.startsWith("pdf:")));assert((await s.redeem({hash:hash(1),slug:"cv-marketing",now})).status==="unavailable");}],
 ["transaction rollback leaves no partial file",async()=>{const {service:s,storage}=harness();storage.failAt="state";let threw=false;try{await s.create(input(1));}catch{threw=true;}assert(threw&&storage.data.size===0);}],
 ["reference grants persist no chunks, reserve atomically, rotate and revoke independently",async()=>{const {service:s,storage}=harness();const reference="fixture."+hash(9);const r=await s.createReference({...input(1),reference,sha:hash(2),size:80});assert(r.status==="ready"&&!JSON.stringify(r).includes(reference));assert(![...storage.data.keys()].some(k=>k.startsWith("pdf:")));const d=await s.redeem({hash:hash(1),slug:"cv-marketing",now});assert(d.reference===reference&&d.sha===hash(2)&&!d.bytes);assert(storage.data.get("state").items[0].requests===1);const rot=await s.rotate({id:id(1),hash:hash(3),slug:"cv-growth",now});assert(rot.item.requests===1);assert((await s.redeem({hash:hash(1),slug:"cv-marketing",now})).status==="unavailable");await s.revoke({id:id(1),now});assert((await s.redeem({hash:hash(3),slug:"cv-growth",now})).status==="unavailable");}],
 ["rolling byte reservation rejects exhausted budget",async()=>{const {service:s,storage}=harness();await s.create(input(1));const state=storage.data.get("state");state.bytes=[{at:now,size:POLICY.maxDailyBytes}];assert((await s.redeem({hash:hash(1),slug:"cv-marketing",now})).status==="unavailable");assert(storage.data.get("state").items[0].requests===0);}]
 ];
}
for(const [name,fn] of makeTests(core))test(name,fn);

test("indefinite references retain historic grants and enforce shared rolling daily reservation",async()=>{
 const data=new Map();let queue=Promise.resolve();const storage={transaction(fn){const p=queue.then(()=>fn({get:async k=>structuredClone(data.get(k)),put:async(k,v)=>data.set(k,structuredClone(v)),delete:async k=>data.delete(k)}));queue=p.catch(()=>{});return p;}};
 const service=new core.ShareCore(storage),now=100*core.POLICY.dayMs,owner="00000000-0000-4000-8000-000000000001",file="00000000-0000-4000-8000-000000000021",id="a".repeat(32),sha="b".repeat(64),hash="c".repeat(64);
 const reference=Buffer.from(JSON.stringify({v:1,scope:"cga-share-read",id,owner,file,sha,size:80,exp:null})).toString("base64url")+"."+"d".repeat(64);
 const issue=await service.createReference({id,hash,filename:"QA.pdf",slug:"permanent",days:0,reference,sha,size:80,now,access:"public"});
 if(issue.item.downloadLimit!==null)throw Error("indefinite policy missing");
 for(let i=0;i<100;i++){const r=await service.redeem({hash:null,slug:"permanent",now,cleanLink:true});if(r.status!=="ready")throw Error("unexpected limit "+i);}
 if((await service.redeem({hash:null,slug:"permanent",now,cleanLink:true})).status!=="unavailable")throw Error("daily guard missing");
 if((await service.redeem({hash:null,slug:"permanent",now:now+core.POLICY.dayMs,cleanLink:true})).status!=="ready")throw Error("daily quota failed to recover");
 const s=data.get("state");delete s.items[0].unlimited;s.items[0].requests=10;data.set("state",s);
 if((await service.redeem({hash:null,slug:"permanent",now:now+core.POLICY.dayMs,cleanLink:true})).status!=="unavailable")throw Error("exhausted historic link reopened");
 const rotated=await service.rotate({id,owner,access:"public",slug:"renewed",hash:"e".repeat(64),now:now+core.POLICY.dayMs});
 if(rotated.status!=="ready"||rotated.item.downloadLimit!==null||rotated.item.requests!==10)throw Error("explicit renewal failed");
 if((await service.redeem({hash:null,slug:"permanent",now:now+core.POLICY.dayMs,cleanLink:true})).status!=="unavailable")throw Error("old URL still usable");
});

test("finite clean links have no accumulated download limit; expiry and old exhausted links remain safe",async()=>{
 const data=new Map();let queue=Promise.resolve();const storage={transaction(fn){const p=queue.then(()=>fn({get:async k=>structuredClone(data.get(k)),put:async(k,v)=>data.set(k,structuredClone(v)),delete:async k=>data.delete(k)}));queue=p.catch(()=>{});return p;}};
 const service=new core.ShareCore(storage),now=100*core.POLICY.dayMs,owner="00000000-0000-4000-8000-000000000001",file="00000000-0000-4000-8000-000000000021",id="a".repeat(32),sha="b".repeat(64),hash="c".repeat(64);
 const reference=Buffer.from(JSON.stringify({v:1,scope:"cga-share-read",id,owner,file,sha,size:80,exp:now+core.POLICY.dayMs})).toString("base64url")+"."+"d".repeat(64);
 const issue=await service.createReference({id,hash,filename:"QA.pdf",slug:"timed-clean",days:1,reference,sha,size:80,now,access:"public"});
 if(issue.item.downloadLimit!==null||issue.item.expires!==now+core.POLICY.dayMs)throw Error("policy");
 for(let i=0;i<12;i++)if((await service.redeem({hash:null,slug:"timed-clean",now,cleanLink:true})).status!=="ready")throw Error("unexpected lifetime limit");
 if((await service.redeem({hash:null,slug:"timed-clean",now:now+core.POLICY.dayMs,cleanLink:true})).status!=="unavailable")throw Error("expired file available");
 const s=data.get("state");delete s.items[0].unlimited;s.items[0].requests=9;data.set("state",s);
 for(let i=0;i<3;i++)if((await service.redeem({hash:null,slug:"timed-clean",now,cleanLink:true})).status!=="ready")throw Error("existing live clean grant blocked");
 const historical=data.get("state");delete historical.items[0].unlimited;historical.items[0].requests=10;data.set("state",historical);
 if((await service.redeem({hash:null,slug:"timed-clean",now,cleanLink:true})).status!=="unavailable")throw Error("exhausted grant silently reopened");
 const renewal=await service.rotate({id,owner,access:"public",slug:"timed-clean",hash:"e".repeat(64),now});
 if(renewal.status!=="ready"||renewal.item.requests!==10||renewal.item.downloadLimit!==null)throw Error("explicit renewal failed");
 if((await service.rotate({id,owner,access:"private",slug:"timed-clean",hash:"f".repeat(64),now})).status!=="conflict")throw Error("invalid conversion allowed");
 if((await service.redeem({hash:null,slug:"timed-clean",now,cleanLink:true})).status!=="ready")throw Error("renewal blocked");
});
