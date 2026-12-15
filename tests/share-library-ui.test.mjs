import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {canShare,shareSlug,parseShareName,accessSlug,copyText,issueCatalogLink,shareUsage} from "../admin/share-ui.js";
const row={id:"synthetic",library_kind:"general",mime:"application/pdf",library_archived:false,scan_status:"clean",scan_sha:"abc",sha:"abc",library_title:"CV de Gestión"};
test("share availability and safe slugs",()=>{
 assert.equal(shareSlug(row.library_title),"cv-de-gestion");assert.equal(shareSlug(".."),"documento");assert.ok(shareSlug("a".repeat(100)).length<=64);
 assert.ok(canShare(row));assert.ok(canShare({...row,library_kind:"otro",library_expires_at:new Date(Date.now()+60000).toISOString()}));assert.equal(canShare({...row,library_expires_at:"2000-01-01T00:00:00Z"}),false);for(const patch of [{library_archived:true},{scan_status:"pending"},{scan_sha:"other"},{library_kind:null},{mime:"image/png"}])assert.equal(canShare({...row,...patch}),false);
});
test("all allowed durations and custom URL; one issue followed by copy",async()=>{
 for(const days of [0,1,3,7,15,30]){
  const steps=[];
  const dialog={configure:async o=>{assert.equal(o.slug,"cv-de-gestion");return {slug:"https://compartir.christianarleo.com/descargar/qa-fixture",days};},copy:async url=>{assert.equal(url,"https://example.invalid/qa");steps.push("copy");}};
  const service={sharePDF:async(id,args)=>{assert.equal(id,row.id);assert.deepEqual(args,{slug:"qa-fixture",days});steps.push("issue");return "https://example.invalid/qa";}};
  assert.equal(await issueCatalogLink({row,service,dialog,onIssued:()=>steps.push("issued")}),true);
  assert.deepEqual(steps,["issue","issued","copy"]);
 }
});
test("cancel, invalid URLs, invalid expiry, and stale state cannot issue",async()=>{
 const service={sharePDF:()=>assert.fail("must not issue")};
 assert.equal(await issueCatalogLink({row,service,dialog:{configure:async()=>null}}),false);
 assert.equal(await issueCatalogLink({row,service,dialog:{configure:async()=>({slug:"qa",days:7})},stillCurrent:()=>false}),false);
 for(const slug of ["bad slug","https://evil.example/qa","qa#t=secret","../qa","qa?test=1"])assert.throws(()=>parseShareName(slug),/nombre o URL/);
 await assert.rejects(()=>issueCatalogLink({row,service,dialog:{configure:async()=>({slug:"qa",days:2})}}),/Vigencia/);
});
test("clipboard succeeds or falls back without falsely reporting success",async()=>{
 let captured="";
 assert.equal(await copyText("qa",{writeText:async text=>{captured=text;}}),true);assert.equal(captured,"qa");
 assert.equal(await copyText("qa",{writeText:async()=>{throw Error("denied");}},()=>true),true);
 assert.equal(await copyText("qa",{},()=>false),false);
});
test("both interfaces use the same service, no misleading redirect",async()=>{
 const [lib,mail,panel,html]=await Promise.all(["cv-library-ui.js","mail-format-ui.js","panel.js","index.html"].map(p=>readFile(new URL("../admin/"+p,import.meta.url),"utf8")));
 assert.match(lib,/btn\("Generar enlace"/);assert.match(lib,/issueCatalogLink/);
 assert.match(panel,/sharePDF:documentService.sharePDF/);assert.match(mail,/issueCatalogLink/);
 assert.match(mail,/if\(!cloudflare\|\|!assetLibrary\?\.sharePDF\|\|!assetLibrary\?\.listAttachments\)button/);
 assert.match(html,/Enlaces activos de mi biblioteca/);assert.match(html,/id="libraryRetention"/);assert.match(html,/id="libraryView"/);assert.match(lib,/Indefinidos/);assert.match(lib,/Temporales/);assert.match(panel,/mountCVLibrary\(\{library:documentLibrary/);
});

test("clean URL modes, reserved names and separate protected result",async()=>{
 assert.equal(parseShareName("https://compartir.christianarleo.com/cv-marketing"),"cv-marketing");
 assert.equal(accessSlug("cv-marketing","public"),"cv-marketing");
 for(const slug of ["admin","api","ui","theme","assets","descargar","cdn-cgi"])assert.throws(()=>accessSlug(slug,"public"),/reservado/);
 assert.throws(()=>accessSlug("cv-marketing","invalid"),/modalidad/);
 for(const access of ["public","protected"]){
  const result={url:"https://compartir.christianarleo.com/cv-marketing",access,...(access==="protected"?{code:"a".repeat(32)}:{})};
  const dialog={configure:async config=>{assert.equal(config.defaultAccess,"public");return {slug:result.url,days:15,access};},copy:async x=>assert.deepEqual(x,result)};
  const service={sharePDF:async(id,args)=>{assert.deepEqual(args,{slug:"cv-marketing",days:15,access});return result;}};
  assert.equal(await issueCatalogLink({row,service,dialog}),true);
 }
});

test("legacy exhaustion is distinct from unlimited clean grants",()=>{
 assert.deepEqual(shareUsage({requests:10}),{unlimited:false,exhausted:true,label:"Agotado · 10/10 usos"});
 assert.equal(shareUsage({requests:9}).exhausted,false);
 assert.deepEqual(shareUsage({requests:42,downloadLimit:null}),{unlimited:true,exhausted:false,label:"42 descargas · sin tope acumulado"});
});
test("exhausted historical URL cannot be copied as an active link",async()=>{
 const ui=await readFile(new URL("../admin/cv-library-ui.js",import.meta.url),"utf8");
 assert.match(ui,/if\(clean&&!usage\.exhausted\)btn\("Copiar URL"/);
 assert.match(ui,/usage\.exhausted\?"Renovar enlace"/);
});

test("only pending own CV PDFs may be shared without an antivirus verdict",()=>{
 const pending={...row,scan_status:"pending",scan_sha:null,sha:"a".repeat(64),size:1024};
 assert.equal(canShare(pending),true);assert.equal(canShare({...pending,library_kind:"personalizado"}),true);
 for(const patch of [{library_kind:null},{library_kind:"otro"},{scan_status:"infected"},{scan_status:"error"},{scan_sha:"a".repeat(64)},{mime:"application/zip"},{library_archived:true},{size:0},{sha:"bad"}])assert.equal(canShare({...pending,...patch}),false);
});
