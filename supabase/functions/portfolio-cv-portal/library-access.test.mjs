import test from "node:test";
import assert from "node:assert/strict";
import {readyLibrary,assignedSource,verifiedOwnPDF} from "./library-access.mjs";
const file={id:"00000000-0000-4000-8000-000000000021",user_id:"00000000-0000-4000-8000-000000000001",name:"cv.pdf",mime:"application/pdf",library_kind:"general",scan_status:"clean",sha:"a".repeat(64),scan_sha:"a".repeat(64)};
const row={library_file_id:file.id,storage_path:null,original_filename:"cv.pdf"};
test("same storage path for explicit assignments",()=>{assert.deepEqual(assignedSource(row,file),{bucket:"cga-mail-files",path:file.user_id+"/"+file.id,filename:file.name});assert.deepEqual(assignedSource({...row,ruc:"QA-B"},file),assignedSource({...row,ruc:"QA-A"},file));});
test("unavailable or mismatched source fails closed",()=>{for(const patch of [{scan_status:"pending"},{scan_status:"infected"},{scan_sha:"b".repeat(64)},{library_kind:null},{mime:"text/plain"},{id:"00000000-0000-4000-8000-000000000099"},{user_id:"../foreign"}])assert.throws(()=>assignedSource(row,{...file,...patch}));assert.throws(()=>assignedSource(row,null));assert.throws(()=>assignedSource({...row,storage_path:"legacy"},file));});
test("legacy assignment denied; archived CV existing assignment remains available",()=>{assert.throws(()=>assignedSource({library_file_id:null,storage_path:"companies/legacy.pdf",original_filename:"legacy.pdf"},null));assert.equal(readyLibrary({...file,library_archived:true}),true);});

test("pending own CV may be assigned; verify storage bytes before issuing URL",async()=>{
 const bytes=new TextEncoder().encode("%PDF-1.4\nsynthetic\n%%EOF"),sha=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
 const pending={...file,scan_status:"pending",scan_sha:null,sha,size:bytes.length,usage_eligible:true};
 assert.equal(readyLibrary(pending),true);assert.equal(assignedSource(row,pending).path,file.user_id+"/"+file.id);
 let contents=bytes;const db={storage:{from:bucket=>({download:async path=>{assert.equal(bucket,"cga-mail-files");assert.equal(path,file.user_id+"/"+file.id);return {data:new Blob([contents])};}})}};
 assert.equal(await verifiedOwnPDF(db,pending),true);contents=bytes.slice();contents[8]^=1;assert.equal(await verifiedOwnPDF(db,pending),false);
 for(const patch of [{library_kind:null},{library_kind:"otro"},{scan_status:"infected"},{scan_status:"error"},{usage_eligible:false}])assert.equal(readyLibrary({...pending,...patch}),false);
});
