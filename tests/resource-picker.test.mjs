import {test} from "node:test";
import assert from "node:assert/strict";
import {visibleResources,reusablePublicLink,canPreviewPDF} from "../admin/resource-picker.mjs";
import {normalizeFileTags} from "../admin/file-preferences.mjs";
const base={mime:"application/pdf",scan_sha:"a",sha:"a",library_expires_at:null,library_archived:false,size:1};
test("groups byte-identical resources without mutating rows or crossing views",()=>{
 const rows=[{...base,id:"1",library_title:"Operación",library_kind:"general",created_at:"2026-01-01"},{...base,id:"2",library_title:"Operación",library_kind:"general",created_at:"2026-02-01"},{...base,id:"3",name:"old.pdf"},{...base,id:"4",library_kind:"general",library_archived:true}];
 assert.deepEqual(visibleResources(rows,{query:"operacion"}).map(x=>x.id),["2"]);
 assert.deepEqual(visibleResources(rows,{view:"other"}).map(x=>x.id),["3"]);
 assert.equal(rows.length,4);
});
test("filters formats and sizes",()=>{const rows=[{...base,id:"1",library_kind:"general",size:2},{...base,id:"2",library_kind:"general",sha:"b",scan_sha:"b",mime:"image/png",size:4}];assert.deepEqual(visibleResources(rows,{type:"image"}).map(r=>r.id),["2"]);assert.deepEqual(visibleResources(rows,{sort:"size"}).map(r=>r.id),["2","1"]);});
test("reuse only a known active public grant, never private or protected credentials",()=>{const g={access:"public",slug:"cv-test",expires:null,downloadLimit:null,requests:0};assert.equal(reusablePublicLink(g),"https://compartir.christianarleo.com/cv-test");for(const x of [{access:"protected"},{access:"private"},{expires:"2020-01-01"},{downloadLimit:10,requests:10},{slug:"admin"},{slug:"x#secret"}])assert.equal(reusablePublicLink({...g,...x}),null);});

test("favorites, recents and tags are private preference-driven selector views",()=>{
 const rows=[{...base,id:"a",name:"a.pdf",library_kind:"general",created_at:"2026-01-01"},{...base,id:"b",name:"b.pdf",library_kind:null,created_at:"2026-02-01"},{...base,id:"c",name:"c.pdf",sha:"c",scan_sha:"c",library_kind:"general",created_at:"2026-03-01"}];
 const preferences=new Map([["a",{favorite:true,tags:["marketing"],last_used_at:"2026-12-05T10:00:00Z"}],["b",{favorite:false,tags:["contratos"],last_used_at:"2026-10-01T10:00:00Z"}],["c",{favorite:false,tags:["marketing"],last_used_at:null}]]);
 assert.deepEqual(visibleResources(rows,{view:"favorites",preferences}).map(r=>r.id),["a"]);
 assert.deepEqual(visibleResources(rows,{view:"recent",preferences,now:Date.parse("2026-12-06T12:00:00Z")}).map(r=>r.id),["a"]);
 assert.deepEqual(visibleResources(rows,{view:"all",preferences,tag:"marketing"}).map(r=>r.id),["a","c"]);
});
test("PDF preview requires a clean, matching, live and bounded PDF",()=>{
 const pdf={...base,id:"pdf",mime:"application/pdf",size:1024,scan_status:"clean",scan_sha:"a",sha:"a",library_archived:false,library_expires_at:null};
 assert.equal(canPreviewPDF(pdf),true);
 for(const patch of [{scan_status:"pending"},{scan_sha:"b"},{library_archived:true},{library_expires_at:"2020-01-01"},{size:6*1024*1024},{mime:"image/png"}])assert.equal(canPreviewPDF({...pdf,...patch}),false);
});
test("file tags are normalized, bounded, unique and safe",()=>{
 assert.deepEqual(normalizeFileTags([" Marketing ","propuestas"]),["Marketing","propuestas"]);
 assert.deepEqual(normalizeFileTags([]),[]);
 for(const value of [["x","X"],["a,b"],["<script>"],["x".repeat(33)],Array.from({length:9},(_,i)=>"tag"+i),[null]])assert.throws(()=>normalizeFileTags(value));
});
