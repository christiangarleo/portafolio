import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {canShare,shareSlug,issueCatalogLink} from "../admin/share-ui.js";
const row={id:"synthetic",library_kind:"general",mime:"application/pdf",library_archived:false,scan_status:"clean",scan_sha:"abc",sha:"abc",library_title:"CV de Gestión"};
test("share availability and safe slugs",()=>{
 assert.equal(shareSlug(row.library_title),"cv-de-gestion");assert.equal(shareSlug(".."),"documento");assert.ok(shareSlug("a".repeat(100)).length<=64);
 assert.ok(canShare(row));for(const patch of [{library_archived:true},{scan_status:"pending"},{scan_sha:"other"},{library_kind:null},{mime:"image/png"}])assert.equal(canShare({...row,...patch}),false);
});
test("single explicit issue, correct expiry, one-time result",async()=>{
 const steps=[];let edits=0;
 const dialog={edit:async(label,initial)=>{steps.push(label);return ++edits===1?"qa-fixture":null;},confirm:async label=>{steps.push(label);return true;}};
 const service={sharePDF:async(id,args)=>{assert.equal(id,row.id);assert.deepEqual(args,{slug:"qa-fixture",days:7});steps.push("issue");return "https://example.invalid/qa";}};
 assert.equal(await issueCatalogLink({row,service,dialog,onIssued:()=>steps.push("issued")}),true);
 assert.equal(steps.filter(x=>x==="issue").length,1);assert.equal(steps.at(-2),"issued");
});
test("cancel or stale state never emits, invalid slug never emits",async()=>{
 const service={sharePDF:()=>assert.fail("must not issue")};
 for(const mode of ["cancel","decline","stale"]){
  const dialog={edit:async()=>mode==="cancel"?null:"qa",confirm:async()=>mode!=="decline"};
  assert.equal(await issueCatalogLink({row,service,dialog,stillCurrent:()=>mode!=="stale"}),false);
 }
 await assert.rejects(()=>issueCatalogLink({row,service,dialog:{edit:async()=>"bad slug",confirm:async()=>true}}),/minúsculas/);
});
test("both interfaces use the same service, no misleading redirect",async()=>{
 const [lib,mail,panel,html]=await Promise.all(["cv-library-ui.js","mail-format-ui.js","panel.js","index.html"].map(p=>readFile(new URL("../admin/"+p,import.meta.url),"utf8")));
 assert.match(lib,/btn\("Generar enlace"/);assert.match(lib,/issueCatalogLink/);
 assert.match(panel,/sharePDF:documentService.sharePDF/);assert.match(mail,/issueCatalogLink/);
 assert.match(mail,/if\(!cloudflare\|\|!assetLibrary\?\.sharePDF\|\|!assetLibrary\?\.listAttachments\)button/);
 assert.match(html,/Enlaces activos de mi biblioteca/);assert.match(lib,/library\.rotateShare/);assert.match(lib,/library\.revokeShare/);assert.match(panel,/listShares:documentService\.listShares/);
});
