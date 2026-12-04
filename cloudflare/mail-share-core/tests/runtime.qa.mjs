// Run only inside isolated CI; uses ephemeral synthetic identity and local Worker.
import assert from "node:assert/strict";
import {randomBytes,createHash} from "node:crypto";
import {spawn} from "node:child_process";
import {readFile,writeFile,rm,mkdtemp} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createRequire} from "node:module";
const tools=join(process.env.RUNNER_TEMP||"", "cga-share-tools");
if(process.env.CI!=="true"||!process.env.RUNNER_TEMP)throw Error("CI only");
const require=createRequire(join(tools,"package.json"));
const {chromium,request}=require("playwright");
const bin=join(tools,"node_modules",".bin","wrangler");
const dir=await mkdtemp(join(tmpdir(),"cga-share-runtime-"));
const origin="https://127.0.0.1:8787",key=randomBytes(32).toString("hex"),password="Q?"+randomBytes(4).toString("hex");
const configPath="wrangler.local.qa.generated.jsonc";
const config=JSON.parse(await readFile("wrangler.candidate.jsonc","utf8"));
config.name="cga-mail-share-local-ci";config.vars={SHARE_ENABLED:"true",SHARE_ORIGIN:origin,SHARE_MODE:"synthetic",ADMIN_KEY:key,ADMIN_PASSWORD:password};
assert.equal(config.workers_dev,false);assert.ok(!config.routes);
const digest=b=>createHash("sha256").update(b).digest("hex");
// Valid single-page PDF with padding in a comment inside a content stream;
// xref, stream length and startxref are recalculated. No real documents.
function fixture(target){
 const build=pad=>{
  const stream="BT /F1 18 Tf 50 700 Td (CGA synthetic runtime QA) Tj ET\n%"+ "x".repeat(pad)+"\n";
  const objects=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>","<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>","<< /Length "+Buffer.byteLength(stream)+" >>\nstream\n"+stream+"endstream"];
  let pdf="%PDF-1.4\n";const offsets=[0];for(let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(pdf));pdf+=(i+1)+" 0 obj\n"+objects[i]+"\nendobj\n";}
  const start=Buffer.byteLength(pdf);pdf+="xref\n0 "+offsets.length+"\n0000000000 65535 f \n"+offsets.slice(1).map(n=>String(n).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size "+offsets.length+" /Root 1 0 R >>\nstartxref\n"+start+"\n%%EOF\n";return Buffer.from(pdf);
 };
 let pad=0;for(let i=0;i<12;i++){const b=build(pad);if(b.length===target)return b;pad+=target-b.length;if(pad<0)throw Error("fixture target");}throw Error("fixture size");
}
let child,browser,api,operator,recipient;let runtimeLog="";
const cleanLog=()=>runtimeLog.replaceAll(key,"[redacted]").replaceAll(password,"[redacted]");
try{
 await writeFile(configPath,JSON.stringify(config,null,2),{flag:"wx",mode:0o600});
 child=spawn(bin,["dev","--local","--config",configPath,"--ip","127.0.0.1","--port","8787","--local-protocol","https","--persist-to",join(dir,"do")],{env:{...process.env,WRANGLER_SEND_METRICS:"false"},stdio:["ignore","pipe","pipe"]});
 for(const s of [child.stdout,child.stderr])s.on("data",b=>{runtimeLog=(runtimeLog+b.toString()).slice(-16000);});
 api=await request.newContext({baseURL:origin,ignoreHTTPSErrors:true,timeout:30000});
 let ready=false;for(let i=0;i<60;i++){if(child.exitCode!==null)break;try{const r=await api.get("/descargar/qa",{timeout:1000});if(r.status()===200){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,500));}
 assert.ok(ready,"local worker readiness");
 assert.equal((await api.get("/admin/share/")).status(),200);assert.match(await (await api.get("/admin/share/")).text(),/Acceso seguro/);
 assert.equal((await api.get("/ui/admin/index.html")).status(),404);
 assert.equal((await api.get("/assets/not-shared.pdf")).status(),404);
 let session="";
 const post=(path,body,admin=false)=>api.post(path,{headers:{Origin:origin,"Content-Type":"application/json",...(admin?{Cookie:session}:{})},data:body,maxRedirects:0});
 assert.equal((await post("/admin/share/api/list",{})).status(),403);
 browser=await chromium.launch({headless:true});
 operator=await browser.newContext({ignoreHTTPSErrors:true,acceptDownloads:true,});
 recipient=await browser.newContext({ignoreHTTPSErrors:true,acceptDownloads:true});
 // Disallow external requests, including navigation/analytics; synthetic assertion stays local.
 for(const ctx of [operator,recipient])await ctx.route("**/*",r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 const page=await operator.newPage(),downloadPage=await recipient.newPage();
 const errors=[];for(const p of [page,downloadPage])p.on("pageerror",()=>errors.push("pageerror"));
 await page.goto(origin+"/admin/share/");await page.locator("#key").fill(password);await page.locator("#submit").click();await page.locator("#form").waitFor({state:"visible"});
 await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,"mobile no horizontal overflow");
 await page.setViewportSize({width:1280,height:800});assert.equal(await page.evaluate(()=>getComputedStyle(document.querySelector(".layout")).gridTemplateColumns.split(" ").length),2,"desktop two columns");
 assert.equal(await page.locator("#count").textContent(),"0 / 5");
 assert.equal(await page.getByRole("link",{name:"Volver al CRM",exact:true}).getAttribute("href"),"https://christianarleo.com/admin/?view=overview");
 const cookies=await operator.cookies();const c=cookies.find(c=>c.name==="__Host-cga_share");assert.ok(c&&c.httpOnly&&c.secure&&c.sameSite==="Strict");session=c.name+"="+c.value;
 const hashes=[];
 for(const [i,size] of [1024,1048576,5242880].entries()){
  const bytes=fixture(size),slug="qa-"+(i+1);
  await page.locator("#create").waitFor({state:"visible"});await page.waitForFunction(()=>!document.getElementById("create").disabled);
  if(i===0){
   await page.locator("#dropzone").evaluate((zone,data)=>{const transfer=new DataTransfer();transfer.items.add(new File([new Uint8Array(data)],"QA-1.pdf",{type:"application/pdf"}));zone.dispatchEvent(new DragEvent("drop",{bubbles:true,cancelable:true,dataTransfer:transfer}));},Array.from(bytes));
   assert.equal(await page.locator("#file-label").textContent(),"QA-1.pdf");assert.equal(await page.locator("#slug").inputValue(),"qa-1");
  }else await page.locator("#pdf").setInputFiles({name:"QA-"+(i+1)+".pdf",mimeType:"application/pdf",buffer:bytes});
  await page.locator("#slug").fill(slug);await page.locator("#days").selectOption(["0","15","30"][i]);await page.locator("#own").check();
  const createResponse=page.waitForResponse(r=>r.url()===origin+"/admin/share/api/create"&&r.request().method()==="POST");
  await page.locator("#create").click();
  const created=await createResponse;assert.equal(created.status(),201,"upload size "+size);
  await page.locator("#result").waitFor({state:"visible"});if(i===0)assert.match(await page.locator("#expiry").textContent(),/Sin vencimiento/);const link=await page.locator("#link").inputValue();
  assert.equal(new URL(link).pathname,"/descargar/"+slug);assert.match(new URL(link).hash,/^#t=[a-f0-9]{64}$/);
  const reduced=size===5242880;await downloadPage.emulateMedia({reducedMotion:reduced?"reduce":"no-preference"});
  const started=Date.now(),download=downloadPage.waitForEvent("download");await downloadPage.goto(link);
  const file=await download;const actual=await readFile(await file.path());
  assert.equal(actual.length,size);assert.equal(digest(actual),digest(bytes));
  await downloadPage.locator("#followup").waitFor({state:"visible"});
  assert.equal(await downloadPage.locator("#title").textContent(),"Gracias por tu tiempo.");
  if(!reduced)assert.ok(Date.now()-started>=1750,"minimum loading presentation");
  assert.ok(await downloadPage.locator(".portrait img").evaluate(img=>getComputedStyle(img).maskImage.includes("linear-gradient")),"portrait fade mask");
  assert.equal(new URL(downloadPage.url()).hash,"");
  assert.equal(await downloadPage.locator("#followup").isVisible(),true);
  assert.equal(await downloadPage.locator("#contact-options").isVisible(),false);
  assert.equal(await downloadPage.locator(".portrait img").evaluate(img=>img.complete&&img.naturalWidth>0),true);
  hashes.push(size);
  const listing=await (await post("/admin/share/api/list",{},true)).json();const item=listing.items.find(x=>x.slug===slug);assert.ok(item);assert.equal(item.requests,1);if(i===0){assert.equal(item.expires,null);assert.match(await page.locator("#list .date").textContent(),/Sin vencimiento/);}else assert.ok(Math.abs(item.expires-Date.now()-[0,15,30][i]*86400000)<60000);
  if(i===0){
   await page.getByRole("button",{name:"Generar nuevo enlace",exact:true}).click();await page.locator("#rotate-dialog").waitFor({state:"visible"});
   await page.locator("#rotate-slug").fill("qa-rotated");const rotatedResponse=page.waitForResponse(r=>r.url()===origin+"/admin/share/api/rotate"&&r.request().method()==="POST");await page.locator("#rotate-submit").click();assert.equal((await rotatedResponse).status(),200);
   await page.waitForFunction(()=>document.getElementById("link").value.includes("/descargar/qa-rotated#t="));const rotatedLink=await page.locator("#link").inputValue();
   await page.waitForFunction(()=>!document.getElementById("create").disabled&&document.getElementById("list").textContent.includes("qa-rotated"));
   assert.equal((await post("/api/redeem",{slug,token:new URL(link).hash.slice(3)})).status(),404);
   page.once("dialog",d=>d.accept());const revoked=page.waitForResponse(r=>r.url()===origin+"/admin/share/api/revoke"&&r.request().method()==="POST");await page.getByRole("button",{name:"Revocar y eliminar copia",exact:true}).click();assert.equal((await revoked).status(),200);
   assert.equal((await post("/api/redeem",{slug:"qa-rotated",token:new URL(rotatedLink).hash.slice(3)})).status(),404);
   await page.waitForFunction(()=>document.getElementById("count").textContent==="0 / 5");
  }else assert.equal((await post("/admin/share/api/revoke",{id:item.id},true)).status(),200);
  assert.equal((await post("/api/redeem",{slug,token:new URL(link).hash.slice(3)})).status(),404);
  const retryResponse=downloadPage.waitForResponse(r=>r.url()===origin+"/api/redeem"&&r.request().method()==="POST");
  await downloadPage.goto(link);assert.equal((await retryResponse).status(),404);await downloadPage.locator("#contact-options").waitFor({state:"visible"});assert.equal(await downloadPage.locator("#title").textContent(),"Enlace no disponible.");assert.equal(await downloadPage.locator("#fallback").isVisible(),false);assert.equal(await downloadPage.locator("#followup").isVisible(),false);assert.equal(new URL(downloadPage.url()).hash,"");
  console.log("PASS local Worker + Chromium PDF roundtrip/revoke: "+size+" bytes");
 }
 const oversized=await api.post("/admin/share/api/create",{headers:{Origin:origin,"Content-Type":"application/pdf",Cookie:session,"X-Own-Document":"true","X-Filename":"oversize.pdf","X-Document-Slug":"oversize","X-Expiry-Days":"1"},data:Buffer.alloc(5242881),maxRedirects:0});assert.equal(oversized.status(),400);
 assert.deepEqual((await (await post("/admin/share/api/list",{},true)).json()).items,[]);
 assert.equal(errors.length,0);assert.equal(hashes.length,3);
 await page.locator("#logout").click();await page.locator("#key").waitFor({state:"visible"});assert.equal((await post("/admin/share/api/list",{},true)).status(),403);
 console.log("PASS session login/logout, route/auth denial, oversize rejection, empty vault and no page errors");
}catch(e){console.error("Local runtime QA failed: "+String(e?.message||"error").replaceAll(key,"[redacted]").replaceAll(password,"[redacted]").replace(/#t=[a-f0-9]{64}/g,"#t=[redacted]"));console.error(cleanLog().replace(/#t=[a-f0-9]{64}/g,"#t=[redacted]"));process.exitCode=1;}
finally{
 await operator?.close();await recipient?.close();await browser?.close();await api?.dispose();
 if(child&&child.exitCode===null){child.kill("SIGTERM");await new Promise(r=>{child.once("exit",r);setTimeout(r,2000).unref();});}
 await rm(configPath,{force:true});await rm(dir,{recursive:true,force:true});
}
