import {test} from "node:test";
import assert from "node:assert/strict";
import {createDocumentService} from "../admin/document-service.js";
import {fileDigest} from "../admin/mail-format.js";
const user="00000000-0000-4000-8000-000000000001",id="10000000-0000-4000-8000-000000000001";
const bytes=new TextEncoder().encode("%PDF-1.4\nsynthetic preference fixture\n%%EOF");
async function harness(downloadBytes=bytes,patch={}){
 const sha=await fileDigest(bytes),row={id,user_id:user,name:"fixture.pdf",mime:"application/pdf",size:bytes.length,sha,scan_status:"clean",scan_sha:sha,library_archived:false,library_expires_at:null,library_kind:"general",library_title:"Fixture",library_retention_days:null,created_at:new Date().toISOString(),...patch};
 const preferences=new Map();let downloadedPath=null;
 const sb={
  from(table){
   const filters={};let payload=null;
   const q={
    select(){return this;},
    eq(k,v){filters[k]=v;return this;},
    order(){return this;},
    limit:async()=>({data:[...preferences.values()],error:null}),
    maybeSingle:async()=>({data:table==="portfolio_crm_files"?(filters.id===id&&filters.user_id===user?row:null):(preferences.get(filters.file_id)||null),error:null}),
    upsert(value){payload=value;return this;},
    single:async()=>{preferences.set(payload.file_id,{...payload});return {data:{...payload},error:null};}
   };
   return q;
  },
  storage:{from:()=>({download:async path=>{downloadedPath=path;return {data:new Blob([downloadBytes],{type:"application/pdf"}),error:null};}})}
 };
 return {service:createDocumentService({sb,actor:()=>user}),preferences,getDownloadedPath:()=>downloadedPath};
}
test("file favorites, tags and recency persist without overwriting one another",async()=>{
 const h=await harness();
 let p=await h.service.setFavorite(id,true);assert.equal(p.favorite,true);
 p=await h.service.setTags(id,["Marketing","Propuestas"]);assert.equal(p.favorite,true);assert.deepEqual(p.tags,["Marketing","Propuestas"]);
 p=await h.service.markRecent(id);assert.equal(p.favorite,true);assert.deepEqual(p.tags,["Marketing","Propuestas"]);assert.ok(p.last_used_at);
 const list=await h.service.listFilePreferences();assert.equal(list.get(id).favorite,true);assert.deepEqual(list.get(id).tags,["Marketing","Propuestas"]);
 await assert.rejects(()=>h.service.setTags(id,["Marketing","marketing"]),/No repitas/);
});
test("PDF preview downloads only the exact verified object and returns a local PDF Blob",async()=>{
 const h=await harness();const blob=await h.service.previewPDF(id);assert.equal(blob.type,"application/pdf");assert.equal(blob.size,bytes.length);assert.equal(h.getDownloadedPath(),user+"/"+id);
});
test("PDF preview rejects bytes that do not match the stored SHA-256",async()=>{
 const other=bytes.slice();other[12]^=1;assert.equal(other.length,bytes.length);
 const h=await harness(other);await assert.rejects(()=>h.service.previewPDF(id),/no coincide|verific|SHA|hash/i);
});

test("own CV pending: preview, download and attachment selection verify original bytes without AV",async()=>{
 const pending={scan_status:"pending",scan_sha:null,usage_eligible:true};
 const h=await harness(bytes,pending);assert.equal((await h.service.previewPDF(id)).size,bytes.length);assert.equal((await h.service.download(id)).blob.size,bytes.length);assert.equal((await h.service.selectAttachment(id)).id,id);
 const corrupt=bytes.slice();corrupt[12]^=1;const bad=await harness(corrupt,pending);await assert.rejects(()=>bad.service.previewPDF(id));await assert.rejects(()=>bad.service.download(id));
 for(const patch of [{library_kind:null},{library_kind:"otro"},{scan_status:"infected"},{scan_status:"error"},{usage_eligible:false}]){
  const x=await harness(bytes,{...pending,...patch});await assert.rejects(()=>x.service.previewPDF(id));await assert.rejects(()=>x.service.download(id));await assert.rejects(()=>x.service.selectAttachment(id));
 }
});
