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
 const input=(n,extra={})=>({id:id(n),hash:hash(n),filename:"CV-Marketing.pdf",slug:"cv-marketing",days:1,own:true,bytes:fixture(),now,...extra});
 const harness=()=>{const storage=new Store();return {storage,service:new ShareCore(storage)};};
 return [
 ["validates own-document declaration, slug, filename, size and PDF envelope",async()=>{const {service:s}=harness();for(const extra of [{own:false},{slug:"../x"},{filename:"a/b.pdf"},{days:2},{bytes:new Uint8Array(100)},{bytes:fixture(POLICY.maxBytes+1)},{hash:"x"}])assert((await s.create(input(1,extra))).status==="invalid");assert(pdfShape(fixture()));}],
 ["5 MiB survives exact chunk roundtrip; private metadata excludes hashes",async()=>{const {storage,service:s}=harness();const b=fixture(POLICY.maxBytes);b[65535]=42;b[65536]=43;const r=await s.create(input(1,{bytes:b}));assert(r.status==="ready"&&!JSON.stringify(r).includes(hash(1)));assert([...storage.data.keys()].filter(k=>k.startsWith("pdf:")).length===80);const d=await s.redeem({hash:hash(1),slug:"cv-marketing",now});assert(d.status==="ready"&&d.bytes.length===b.length&&d.bytes.every((x,i)=>x===b[i]));}],
 ["five live slots and five rolling daily issuances, including concurrent creates",async()=>{const {service:s}=harness();const results=await Promise.all(Array.from({length:6},(_,i)=>s.create(input(i+1))));assert(results.filter(r=>r.status==="ready").length===5);await s.revoke({id:id(1),now});assert((await s.create(input(7))).status==="limit");assert((await s.create(input(7,{now:now+POLICY.dayMs}))).status==="ready");}],
 ["token and slug required, guesses do not write",async()=>{const {storage,service:s}=harness();await s.create(input(1));const writes=storage.writes;assert((await s.redeem({hash:hash(2),slug:"cv-marketing",now})).status==="unavailable");assert((await s.redeem({hash:hash(1),slug:"other",now})).status==="unavailable");assert(storage.writes===writes);}],
 ["atomic download limit under concurrent attempts",async()=>{const {service:s}=harness();await s.create(input(1));const r=await Promise.all(Array.from({length:12},()=>s.redeem({hash:hash(1),slug:"cv-marketing",now})));assert(r.filter(x=>x.status==="ready").length===10);}],
 ["rotation invalidates old token, preserves requests, expiry and issuance budget",async()=>{const {service:s}=harness();const initial=await s.create(input(1));await s.redeem({hash:hash(1),slug:"cv-marketing",now});const r=await s.rotate({id:id(1),hash:hash(9),slug:"cv-growth",now});assert(r.item.requests===1&&r.item.expires===initial.item.expires);assert((await s.redeem({hash:hash(1),slug:"cv-marketing",now})).status==="unavailable");assert((await s.redeem({hash:hash(9),slug:"cv-growth",now})).status==="ready");}],
 ["expiry denies immediately and cleanup removes chunks",async()=>{const {service:s,storage}=harness();await s.create(input(1));assert((await s.redeem({hash:hash(1),slug:"cv-marketing",now:now+POLICY.dayMs})).status==="unavailable");await s.cleanup(now+POLICY.dayMs);assert(![...storage.data.keys()].some(k=>k.startsWith("pdf:")));}],
 ["revoke deletes chunks and invalidates token",async()=>{const {service:s,storage}=harness();await s.create(input(1));assert((await s.revoke({id:id(1),now})).status==="revoked");assert(![...storage.data.keys()].some(k=>k.startsWith("pdf:")));assert((await s.redeem({hash:hash(1),slug:"cv-marketing",now})).status==="unavailable");}],
 ["transaction rollback leaves no partial file",async()=>{const {service:s,storage}=harness();storage.failAt="state";let threw=false;try{await s.create(input(1));}catch{threw=true;}assert(threw&&storage.data.size===0);}],
 ["rolling byte reservation rejects exhausted budget",async()=>{const {service:s,storage}=harness();await s.create(input(1));const state=storage.data.get("state");state.bytes=[{at:now,size:POLICY.maxDailyBytes}];assert((await s.redeem({hash:hash(1),slug:"cv-marketing",now})).status==="unavailable");assert(storage.data.get("state").items[0].requests===0);}]
 ];
}
for(const [name,fn] of makeTests(core))test(name,fn);
