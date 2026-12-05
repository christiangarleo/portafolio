import {chromium} from "playwright";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const html=await readFile(new URL("../empresa/index.html",import.meta.url),"utf8");
const script=await readFile(new URL("../empresa/empresa.js",import.meta.url),"utf8");
const origin="http://127.0.0.1:8765",token="a".repeat(64),id="00000000-0000-4000-8000-000000000021";
const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage(),calls=[],errors=[];
 page.on("pageerror",e=>errors.push(e.message));
 await page.addInitScript(()=>{window.CGALang={current:"es",t:s=>s};HTMLAnchorElement.prototype.click=function(){if(this.href.includes("/qa-download"))return;};});
 let valid=true;
 await page.route("**/*",async route=>{
  const url=new URL(route.request().url());
  if(url.origin===origin&&url.pathname==="/empresa/")return route.fulfill({contentType:"text/html",body:html});
  if(url.origin===origin&&url.pathname==="/empresa/empresa.js")return route.fulfill({contentType:"text/javascript",body:script});
  if(url.pathname.endsWith("/functions/v1/portfolio-cv-portal")){
   const headers={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
   if(route.request().method()==="OPTIONS")return route.fulfill({status:204,headers});
   const b=route.request().postDataJSON();calls.push(b);
   const reply=(status,json)=>route.fulfill({status,headers,contentType:"application/json",body:JSON.stringify(json)});
   if(b.action==="resolve")return reply(200,{status:"not_found"});
   if(!valid||b.token!==token||b.ruc!=="QA-B")return reply(404,{error:"Este acceso no está disponible"});
   if(b.action==="resolve_private_cv")return reply(200,{status:"company",company:"QA B",items:[{id,position:"Growth",expires_at:"2027-01-01T00:00:00Z",available:true}]});
   if(b.action==="download_private_cv"&&b.id===id)return reply(200,{status:"ready",url:origin+"/qa-download"});
   return reply(404,{error:"No disponible"});
  }
  if(url.origin===origin&&url.pathname.endsWith(".js"))return route.fulfill({contentType:"text/javascript",body:""});
  if(url.origin===origin&&url.pathname.endsWith(".css"))return route.fulfill({contentType:"text/css",body:""});
  return route.abort();
 });
 await page.goto(origin+"/empresa/?ruc=QA-B#cv_access="+token);
 await page.locator("#companySection").waitFor({state:"visible"});assert.equal(new URL(page.url()).hash,"");
 assert(calls.some(b=>b.action==="resolve_private_cv"&&b.token===token&&b.ruc==="QA-B"));
 await page.locator("#vacancies button[data-cv-id]").click();await page.getByText("Descargar CV ahora",{exact:true}).waitFor();assert(calls.some(b=>b.action==="download_private_cv"&&b.id===id&&b.token===token));
 valid=false;await page.goto('about:blank');await page.goto(origin+"/empresa/?ruc=QA-B#cv_access="+token);await page.getByText(/No pudimos cargar el portal/).waitFor();assert.equal(await page.locator("#companySection").isVisible(),false);
 valid=true;await page.goto('about:blank');await page.goto(origin+"/empresa/?ruc=QA-A#cv_access="+token);await page.getByText(/No pudimos cargar el portal/).waitFor();assert.equal(await page.locator("#companySection").isVisible(),false);
 await page.goto('about:blank'); await page.goto(origin+"/empresa/?ruc=QA-B");await page.locator("#emptySection").waitFor({state:"visible"});assert.equal(await page.locator("#companySection").isVisible(),false);
 assert(calls.some(b=>b.action==="resolve"&&!b.token));assert.deepEqual(errors,[]);
 console.log("PASS portal browser: scoped token, fragment cleanup, download, invalid/revoked and public intake");
}finally{await browser.close();}
