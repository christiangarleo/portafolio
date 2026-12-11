import test from "node:test";
import assert from "node:assert/strict";
import {createCleanup} from "../supabase/functions/portfolio-document-expiry/cleanup.mjs";
import {createDocumentService} from "../admin/document-service.js";
import {FILE_MAX,fileDigest} from "../admin/mail-format.js";
const owner="00000000-0000-4000-8000-000000000001",file="00000000-0000-4000-8000-000000000021",lease="00000000-0000-4000-8000-000000000031",nonce="a".repeat(64),bridgeKey="b".repeat(64);
test("cleanup revokes before storage removal and finishes only after success; failures are deferred",async()=>{
 for(const fail of ["none","claim","revoke","storage","finish"]){
  const events=[];
  const db={rpc:async(name,args)=>{
   if(name==="cga_claim_expired_files"){events.push("claim");assert.equal(args.p_nonce,nonce);return fail==="claim"?{error:true}:{data:[{file_id:file,owner_id:owner,lease_id:lease}]};}
   events.push("finish");assert.equal(name,"cga_finish_expired_file");assert.deepEqual(args,{p_file:file,p_lease:lease});return {data:fail!=="finish"};
  },storage:{from(bucket){assert.equal(bucket,"cga-mail-files");return {remove:async paths=>{events.push("storage");assert.deepEqual(paths,[owner+"/"+file]);return {error:fail==="storage"};}};}}};
  const clean=createCleanup({db,bridgeKey,fetcher:async(url,opts)=>{
   events.push("revoke");assert.equal(url,"https://compartir.christianarleo.com/api/bridge/revoke-file");assert.deepEqual(JSON.parse(opts.body),{owner,file_id:file});assert.equal(opts.redirect,"error");assert.equal(opts.headers["X-CGA-Bridge-Key"],bridgeKey);
   return Response.json({status:"revoked",count:0},{status:fail==="revoke"?503:200});
  }});
  assert.equal((await clean("wrong")).status,403);assert.deepEqual(events,[]);
  const r=await clean(nonce);
  assert.equal(r.status,fail==="none"?200:fail==="claim"?403:503);
  assert.deepEqual(events,fail==="claim"?["claim"]:fail==="revoke"?["claim","revoke"]:fail==="storage"?["claim","revoke","storage"]:["claim","revoke","storage","finish"]);
 }
});
test("invalid cleanup claims cannot reach storage or Worker",async()=>{
 const clean=createCleanup({bridgeKey,db:{rpc:async()=>({data:[{file_id:"../other",owner_id:owner,lease_id:lease}]}),storage:{from:()=>assert.fail("no storage")}},fetcher:()=>assert.fail("no network")});
 assert.equal((await clean(nonce)).status,503);
});
test("library, CV assignment, traditional attachment and Share sets are independent",async()=>{
 const row={id:file,mime:"application/pdf",scan_status:"clean",sha:"x",scan_sha:"x",library_kind:"general",library_archived:false,library_expires_at:null};
 const rows=[row,{...row,id:"other",library_kind:"otro"},{...row,id:"temp",library_expires_at:new Date(Date.now()+60000).toISOString()},{...row,id:"expired",library_expires_at:"2000-01-01T00:00:00Z"},{...row,id:"text",library_kind:"otro",mime:"text/plain"},{...row,id:"archived",library_archived:true}];
 const q={select:()=>q,eq:()=>q,not:()=>q,order:()=>q,limit:async()=>({data:rows})};
 const svc=createDocumentService({sb:{from:()=>q},actor:()=>owner});
 assert.equal((await svc.listDocuments()).length,6);
 assert.deepEqual((await svc.listCV()).map(x=>x.id),[file,"archived"]);
 assert.deepEqual((await svc.listAttachments()).map(x=>x.id),[file,"other","text"]);
 assert.deepEqual((await svc.listShareable()).map(x=>x.id),[file,"other","temp"]);
});
test("dedup refuses a permanent-to-temporary conversion",async()=>{
 const pdf=new File(["%PDF-1.4\nsynthetic test\n%%EOF\n"],"qa.pdf",{type:"application/pdf"});
 const sha=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await pdf.arrayBuffer())),x=>x.toString(16).padStart(2,"0")).join("");
 const row={id:file,name:pdf.name,mime:pdf.type,size:pdf.size,sha,scan_sha:sha,scan_status:"clean",library_kind:"otro",library_title:"Existing",library_archived:false,library_retention_days:null,library_expires_at:null};
 const q={select:()=>q,eq:()=>q,not:()=>q,maybeSingle:async()=>({data:row}),insert:()=>assert.fail("No duplicate insert")};
 const svc=createDocumentService({sb:{from:()=>q,storage:{from:()=>assert.fail("No duplicate upload")}},actor:()=>owner});
 await assert.rejects(()=>svc.uploadDocument(pdf,"Temporary","otro",1),/otra clasificación o permanencia/);
});


test("real document service validates all supported extension signatures and binds upload to owner",async()=>{
 const rows=new Map(),objects=new Map(),writes=[];
 const sb={from(table){assert.equal(table,"portfolio_crm_files");const filters={};const q={select:()=>q,eq:(k,v)=>{filters[k]=v;return q;},not:()=>q,maybeSingle:async()=>{assert.equal(filters.user_id,owner);return {data:filters.id?rows.get(filters.id)||null:null};},insert:async row=>{assert.equal(row.user_id,owner);rows.set(row.id,{...row,scan_status:"pending",scan_sha:null,library_archived:false,library_expires_at:null});writes.push(row.id);return {error:null};}};return q;},storage:{from(bucket){assert.equal(bucket,"cga-mail-files");return {upload:async(path,blob,opts)=>{assert.equal(path,owner+"/"+path.split("/")[1]);assert.ok(rows.has(path.split("/")[1]));assert.equal(opts.upsert,false);objects.set(path,blob);return {error:null};},download:async path=>({data:objects.get(path)||null})};}}};
 const svc=createDocumentService({sb,actor:()=>owner});
 // Minimal accepted byte signatures are not a full document/container parser or antivirus.
 const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=","base64");
 const archive=new Uint8Array([80,75,3,4,0,0,0,0]);
 const cases=[["a.pdf","%PDF-1.4\nfixture"],["a.png",png],["a.jpg",new Uint8Array([255,216,255,0,255,217])],["a.jpeg",new Uint8Array([255,216,255,1,255,217])],["a.webp","RIFF0000WEBP0000"],["a.gif","GIF89a00000000"],["a.txt","Texto UTF-8"],...["zip","docx","xlsx","pptx"].map(ext=>["a."+ext,archive])];
 for(const [name,bytes] of cases){const file=new File([bytes],name);const saved=await svc.upload(file,false);assert.equal(saved.scan_status,"pending");assert.equal(saved.size,file.size);assert.equal(saved.sha,await fileDigest(new Uint8Array(await file.arrayBuffer())));assert.ok(objects.has(owner+"/"+saved.id));assert.equal(svc.descriptor(saved,"a").id,saved.id);}
 const n=writes.length;
 for(const bad of [new File(["wrong"],"bad.pdf"),new File(["x"],"bad.exe"),new File([""],"empty.txt"),new File([new Uint8Array(FILE_MAX+1)],"large.txt"),new File([new Uint8Array([0])],"binary.txt")])await assert.rejects(()=>svc.upload(bad,false));
 await assert.rejects(()=>svc.upload(new File(["%PDF-"],"not-image.pdf"),true));
 assert.equal(writes.length,n);
 const saved=await svc.upload(new File([png],"photo.png"),true),row=rows.get(saved.id);
 await assert.rejects(()=>svc.preview(saved.id));
 row.scan_status="clean";row.scan_sha=row.sha;
 assert.match(await svc.preview(saved.id),/^blob:/);
 row.library_archived=true;await assert.rejects(()=>svc.preview(saved.id),/archivada/);
 row.library_archived=false;row.scan_sha="b".repeat(64);await assert.rejects(()=>svc.preview(saved.id),/verificada/);
 row.scan_sha=row.sha;row.library_expires_at="2099-01-01T00:00:00Z";await assert.rejects(()=>svc.preview(saved.id),/temporal/);
 svc.clear();
});
test("upload response from obsolete session cannot start storage write",async()=>{
 let actor=owner,uploads=0;const other="00000000-0000-4000-8000-000000000099";
 const q={select:()=>q,eq:()=>q,not:()=>q,maybeSingle:async()=>({data:null}),insert:async()=>{actor=other;return {error:null};}};
 const svc=createDocumentService({sb:{from:()=>q,storage:{from:()=>{uploads++;throw Error("stale storage call");}}},actor:()=>actor});
 await assert.rejects(()=>svc.upload(new File(["safe"],"test.txt"),false),/Sesión modificada/);assert.equal(uploads,0);
});
