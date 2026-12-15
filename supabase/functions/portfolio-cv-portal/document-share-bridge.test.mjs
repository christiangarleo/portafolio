import {test} from "node:test";
import assert from "node:assert/strict";
import {webcrypto} from "node:crypto";
import {createShareBridge} from "./document-share-bridge.mjs";
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const owner="00000000-0000-4000-8000-000000000001",file="00000000-0000-4000-8000-000000000021",other="00000000-0000-4000-8000-000000000002",bridgeKey="a".repeat(64),referenceKey="b".repeat(64),bytes=new TextEncoder().encode("%PDF-1.4\nfixture only\n%%EOF\n");
const sha=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
const request=(headers={})=>new Request("https://example.invalid",{method:"POST",headers});
function fixture(){
 let now=1_000_000,actor=owner,approved=true,corrupt=false,sent=[],downloads=0;
 const row={id:file,user_id:owner,name:"CV.pdf",mime:"application/pdf",size:bytes.length,sha,scan_sha:sha,scan_status:"clean",library_kind:"general",library_archived:false};
 const db={auth:{getUser:async token=>token==="valid"?{data:{user:{id:actor,email:"a@example.invalid"}}}:{error:true}},from(table){let filter={};const q={select(){return q},eq(k,v){filter[k]=v;return q},async maybeSingle(){if(table==="portfolio_cv_admins")return {data:approved?{user_id:actor,approved_email:"a@example.invalid"}:null};return {data:filter.id===row.id&&filter.user_id===row.user_id?{...row}:null};}};return q;},storage:{from(bucket){assert.equal(bucket,"cga-mail-files");return {download:async path=>{downloads++;assert.equal(path,owner+"/"+file);return {data:new Blob([corrupt?new Uint8Array(bytes.length):bytes])};}};}}};
 const fetcher=async(url,options)=>{assert.equal(url,"https://compartir.christianarleo.com/api/bridge/create");assert.equal(options.headers["X-CGA-Bridge-Key"],bridgeKey);const body=JSON.parse(options.body);sent.push(body);return Response.json({status:"ready",item:{id:body.id},link:"https://compartir.christianarleo.com/descargar/"+body.slug+"#t="+"c".repeat(64)},{status:201});};
 const handle=createShareBridge({db,bridgeKey,referenceKey,fetcher,clock:()=>now});
 const issue=(patch={},token="valid")=>handle(request({Authorization:"Bearer "+token}),{action:"share_issue",file_id:file,slug:"cv-qa",days:7,...patch});
 const read=(reference,key=bridgeKey,headers={})=>handle(request({"X-CGA-Bridge-Key":key,...headers}),{action:"share_read",reference});
 return {issue,read,row,sent,downloads:()=>downloads,actor:v=>actor=v,approved:v=>approved=v,corrupt:v=>corrupt=v,advance:v=>now+=v,db,fetcher};
}
test("only authorized owner can issue and bridge never sends PDF bytes or service credential",async()=>{const f=fixture();assert.equal((await f.issue({},"invalid")).status,403);f.approved(false);assert.equal((await f.issue()).status,403);f.approved(true);f.actor(other);assert.equal((await f.issue()).status,403);f.actor(owner);f.row.scan_status="pending";assert.equal((await f.issue()).status,403);f.row.scan_status="clean";f.row.library_archived=true;assert.equal((await f.issue()).status,403);f.row.library_archived=false;f.row.library_kind=null;assert.equal((await f.issue()).status,403);f.row.library_kind="general";const r=await f.issue();assert.equal(r.status,200);assert.equal(f.sent.length,1);assert.equal(f.downloads(),0);assert.deepEqual(Object.keys(f.sent[0]).sort(),["days","filename","id","reference","sha","size","slug"]);assert(!JSON.stringify(r).includes(f.sent[0].reference));});
test("read requires bridge credential and signed reference, rechecks scan, owner, size and byte hash",async()=>{const f=fixture();await f.issue();const ref=f.sent[0].reference;assert.equal((await f.read(ref,"d".repeat(64))).status,403);assert.equal((await f.read(ref,bridgeKey,{Origin:"https://evil.example"})).status,403);assert.equal((await f.read(ref.slice(0,-1)+(ref.endsWith("0")?"1":"0"))).status,403);assert.equal(f.downloads(),0);assert.deepEqual((await f.read(ref)).bytes,bytes);f.row.library_archived=true;assert.equal((await f.read(ref)).status,200);f.row.scan_sha="0".repeat(64);assert.equal((await f.read(ref)).status,403);f.row.scan_sha=sha;f.corrupt(true);assert.equal((await f.read(ref)).status,403);f.corrupt(false);f.advance(7*86400000);assert.equal((await f.read(ref)).status,403);});
test("bridge fails closed without independent runtime keys",async()=>{const f=fixture();const h=createShareBridge({db:f.db,bridgeKey,referenceKey:bridgeKey,fetcher:f.fetcher});assert.equal((await h(request(),{action:"share_issue"})).status,503);assert.equal(f.sent.length,0);});

test("own pending CV issuance validates bytes, preserves quarantine and rechecks each redemption",async()=>{
 const f=fixture();f.row.scan_status="pending";f.row.scan_sha=null;
 f.row.library_kind=null;assert.equal((await f.issue()).status,403);
 f.row.library_kind="otro";assert.equal((await f.issue()).status,403);
 f.row.library_kind="general";f.corrupt(true);assert.equal((await f.issue()).status,409);assert.equal(f.sent.length,0);
 f.corrupt(false);assert.equal((await f.issue()).status,200);assert.equal(f.row.scan_status,"pending");assert.equal(f.row.scan_sha,null);
 const ref=f.sent[0].reference;assert.deepEqual((await f.read(ref)).bytes,bytes);
 f.row.scan_status="infected";assert.equal((await f.read(ref)).status,403);
 f.row.scan_status="error";assert.equal((await f.read(ref)).status,403);
 f.row.scan_status="pending";f.corrupt(true);assert.equal((await f.read(ref)).status,403);
});
