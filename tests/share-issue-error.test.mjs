import test from "node:test";import assert from "node:assert/strict";import {createDocumentService} from "../admin/document-service.js";
const owner="00000000-0000-4000-8000-000000000001",id="00000000-0000-4000-8000-000000000021",sha="a".repeat(64);
function service(status){
 const row={id,name:"qa.pdf",mime:"application/pdf",size:607,sha,scan_sha:sha,scan_status:"clean",library_kind:"general",library_title:"QA",library_archived:false};
 const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:row})};
 return createDocumentService({actor:()=>owner,sb:{from:()=>q,functions:{invoke:async()=>({error:{context:{status}}})}}});
}
test("quota and conflict are explained without suggesting blind retry",async()=>{
 await assert.rejects(()=>service(429).sharePDF(id,{slug:"qa",days:7}),/5 emisiones en las últimas 24 horas/);
 await assert.rejects(()=>service(409).sharePDF(id,{slug:"qa",days:7}),/nombre de enlace está ocupado/);
 await assert.rejects(()=>service(503).sharePDF(id,{slug:"qa",days:7}),/Consultá los enlaces existentes/);
});
