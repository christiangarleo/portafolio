import {test} from "node:test";
import assert from "node:assert/strict";
import {visibleResources,reusablePublicLink} from "../admin/resource-picker.mjs";
const base={mime:"application/pdf",scan_sha:"a",sha:"a",library_expires_at:null,library_archived:false,size:1};
test("groups byte-identical resources without mutating rows or crossing views",()=>{
 const rows=[{...base,id:"1",library_title:"Operación",library_kind:"general",created_at:"2026-01-01"},{...base,id:"2",library_title:"Operación",library_kind:"general",created_at:"2026-02-01"},{...base,id:"3",name:"old.pdf"},{...base,id:"4",library_kind:"general",library_archived:true}];
 assert.deepEqual(visibleResources(rows,{query:"operacion"}).map(x=>x.id),["2"]);
 assert.deepEqual(visibleResources(rows,{view:"other"}).map(x=>x.id),["3"]);
 assert.equal(rows.length,4);
});
test("filters formats and sizes",()=>{const rows=[{...base,id:"1",library_kind:"general",size:2},{...base,id:"2",library_kind:"general",sha:"b",scan_sha:"b",mime:"image/png",size:4}];assert.deepEqual(visibleResources(rows,{type:"image"}).map(r=>r.id),["2"]);assert.deepEqual(visibleResources(rows,{sort:"size"}).map(r=>r.id),["2","1"]);});
test("reuse only a known active public grant, never private or protected credentials",()=>{const g={access:"public",slug:"cv-test",expires:null,downloadLimit:null,requests:0};assert.equal(reusablePublicLink(g),"https://compartir.christianarleo.com/cv-test");for(const x of [{access:"protected"},{access:"private"},{expires:"2020-01-01"},{downloadLimit:10,requests:10},{slug:"admin"},{slug:"x#secret"}])assert.equal(reusablePublicLink({...g,...x}),null);});
