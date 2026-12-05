import {test} from "node:test";
import assert from "node:assert/strict";
import {createDocumentService} from "./document-service.js";
const owner="00000000-0000-4000-8000-000000000001";
function fixture(){
 const rows=[],objects=new Map();let actor=owner,writes=0;
 const sb={from(){let filters=[],op="select",patch;const q={
 select(){return q;},eq(k,v){filters.push(r=>r[k]===v);return q;},not(k){filters.push(r=>r[k]!=null);return q;},order(){return q;},limit(){return q;},
 async insert(row){if(rows.some(r=>r.user_id===row.user_id&&r.sha===row.sha&&r.library_kind))return {error:{code:"23505"}};rows.push({...row,scan_status:"pending",library_archived:false});return {};},
 update(v){op="update";patch=v;return q;},
 async maybeSingle(){return {data:rows.filter(r=>filters.every(f=>f(r)))[0]||null};},
 async single(){const r=rows.filter(r=>filters.every(f=>f(r)))[0];if(!r)return {error:{}};if(op==="update")Object.assign(r,patch);return {data:r};},
 then(resolve,reject){return Promise.resolve({data:rows.filter(r=>filters.every(f=>f(r)))}).then(resolve,reject);}
 };return q;},storage:{from(){return {async upload(path,blob){if(objects.has(path))return {error:{statusCode:"409"}};objects.set(path,blob);writes++;return {};},async download(path){return {data:objects.get(path)};}};}}};
 const service=createDocumentService({sb,actor:()=>actor});
 const lib={list:service.listCV,upload:service.uploadCV,edit:service.editCV,download:id=>service.download(id,{cvOnly:true}),clear:service.clear};
 return {lib,service,rows,objects,writes:()=>writes,logout:()=>{actor=null;lib.clear();}};
}
const file=()=>new File(["%PDF-1.4\n%%EOF\n"],"CV.pdf",{type:"application/pdf"});
test("same PDF uses one immutable object even when title or kind changes",async()=>{
 const h=fixture(),a=await h.lib.upload(file(),"Marketing","general"),b=await h.lib.upload(file(),"Growth","personalizado");
 assert.equal(a.id,b.id);assert.equal(b.existing,true);assert.equal(h.writes(),1);assert.equal((await h.lib.list()).length,1);
 await h.lib.edit(a.id,{title:"Growth",archived:true});assert.equal(h.rows[0].library_archived,true);
 await h.lib.edit(a.id,{archived:false});assert.equal(h.rows[0].library_archived,false);
 await assert.rejects(h.lib.download(a.id),/aprobado/);
 Object.assign(h.rows[0],{scan_status:"clean",scan_sha:h.rows[0].sha});
 assert.equal((await h.lib.download(a.id)).blob.size,file().size);
 h.logout();await assert.rejects(h.lib.list(),/Sesión/);
});
test("reject non-PDF and oversize before storage",async()=>{
 const h=fixture();
 await assert.rejects(h.lib.upload(new File(["abc"],"x.txt"),"x","general"),/PDF/);
 await assert.rejects(h.lib.upload(new File([new Uint8Array(5242881)],"x.pdf"),"x","general"),/5 MiB/);
 assert.equal(h.rows.length,0);assert.equal(h.writes(),0);
});

test("traditional attachment reuses an existing catalog CV without another object",async()=>{const h=fixture(),a=await h.lib.upload(file(),"Marketing","general");Object.assign(h.rows[0],{scan_status:"clean",scan_sha:h.rows[0].sha});const b=await h.service.upload(file());assert.equal(a.id,b.id);assert.equal(h.writes(),1);await h.lib.edit(a.id,{archived:true});await assert.rejects(h.service.upload(file()),/archivado/);assert.equal(h.writes(),1);});
