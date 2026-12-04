import test from "node:test";
import assert from "node:assert/strict";
import {readyLibrary,assignedSource} from "./library-access.mjs";
const file={id:"00000000-0000-4000-8000-000000000021",user_id:"00000000-0000-4000-8000-000000000001",name:"cv.pdf",mime:"application/pdf",library_kind:"general",scan_status:"clean",sha:"a".repeat(64),scan_sha:"a".repeat(64)};
const row={library_file_id:file.id,storage_path:null,original_filename:"cv.pdf"};
test("same storage path for explicit assignments",()=>{assert.deepEqual(assignedSource(row,file),{bucket:"cga-mail-files",path:file.user_id+"/"+file.id,filename:file.name});assert.deepEqual(assignedSource({...row,ruc:"QA-B"},file),assignedSource({...row,ruc:"QA-A"},file));});
test("unavailable or mismatched source fails closed",()=>{for(const patch of [{scan_status:"pending"},{scan_status:"infected"},{scan_sha:"b".repeat(64)},{library_kind:null},{mime:"text/plain"},{id:"00000000-0000-4000-8000-000000000099"},{user_id:"../foreign"}])assert.throws(()=>assignedSource(row,{...file,...patch}));assert.throws(()=>assignedSource(row,null));assert.throws(()=>assignedSource({...row,storage_path:"legacy"},file));});
test("legacy assignment preserved; archived CV existing assignment remains available",()=>{assert.deepEqual(assignedSource({library_file_id:null,storage_path:"companies/legacy.pdf",original_filename:"legacy.pdf"},null),{bucket:"cv-personalizados",path:"companies/legacy.pdf",filename:"legacy.pdf"});assert.equal(readyLibrary({...file,library_archived:true}),true);});
