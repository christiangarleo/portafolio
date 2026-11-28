import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {chromium} from "playwright";
const format=await readFile(new URL("./mail-format.js",import.meta.url),"utf8");
const ui=await readFile(new URL("./mail-format-ui.js",import.meta.url),"utf8");
const html='<!doctype html><html lang="es"><meta name="viewport" content="width=device-width,initial-scale=1"><form><textarea id="body" maxlength="5000"></textarea></form><script type="module" src="/test.js"></script></html>';
const script='import {attachMailFormat} from "/mail-format-ui.js";const body=document.getElementById("body");const sender=document.createElement("select");sender.append(new Option("hola","hola"),new Option("correo","correo"));body.before(sender);const format=attachMailFormat(body,{sender,signatureProvider:()=>({items:[{id:"a",name:"Profesional",account:"hola",body:"**Firma QA**\\n[Web](https://christianarleo.com)"}],defaults:{}})});body.before(format.element);window.fixture=format;';
const server=createServer((req,res)=>{const path=new URL(req.url,"http://localhost").pathname;const files={"/":html,"/mail-format.js":format,"/mail-format-ui.js":ui,"/test.js":script};if(!Object.hasOwn(files,path)){res.writeHead(404).end();return;}res.writeHead(200,{"Content-Type":path==="/"?"text/html; charset=utf-8":"text/javascript; charset=utf-8","Content-Security-Policy":"default-src 'self'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; object-src 'none'","Cache-Control":"no-store"});res.end(files[path]);});
await new Promise(r=>server.listen(0,"127.0.0.1",r));const origin="http://127.0.0.1:"+server.address().port;let browser,passes=0;
function pass(label){passes++;console.log("PASS "+label);}
try{
 browser=await chromium.launch();const page=await browser.newPage({viewport:{width:390,height:844}});const errors=[];page.on("pageerror",e=>errors.push(e.message));await page.goto(origin);await page.getByRole("button",{name:"Negrita",exact:true}).waitFor();
 await page.locator("#body").fill("Hola");await page.locator("#body").selectText();await page.getByRole("button",{name:"Negrita",exact:true}).click();assert.equal(await page.locator("#body").inputValue(),"**Hola**");assert.equal(await page.locator("details strong").textContent(),"Hola");pass("mobile toolbar and bold preview");
 await page.getByLabel("Firma del mensaje").selectOption("a");assert.equal(await page.locator("details strong").last().textContent(),"Firma QA");assert.equal(await page.locator("details a").getAttribute("href"),"https://christianarleo.com/");pass("saved signature selection");
 const payload=await page.evaluate(()=>window.fixture.payload());assert.equal(payload.format,"cga-rich-v1");assert(payload.body.startsWith("[CGA-RICH-V1]\n"));pass("rich payload carries format marker");
 await page.locator("details a").click();assert.equal(page.url(),origin+"/");pass("preview cannot navigate away");
 await page.evaluate(()=>window.fixture.lock(true));assert(await page.getByLabel("Firma del mensaje").isDisabled());pass("toolbar locked during send");
 await page.evaluate(()=>window.fixture.lock(false));await page.locator("#body").fill("<img src=x onerror=alert(1)>");assert.equal(await page.locator("details img").count(),0);assert((await page.locator("details").textContent()).includes("<img"));pass("preview escapes arbitrary markup");
 assert.deepEqual(errors,[]);pass("no browser runtime errors");
 console.log(JSON.stringify({passes,failures:0,scope:"isolated formatting toolbar, no provider calls"}));
}finally{await browser?.close();server.close();}
