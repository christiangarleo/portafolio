// Exact viewport screenshot evidence using the runner's Chrome and Node WebSocket.
// Only local synthetic fixtures; no external origin, account or provider.
import {spawn} from "node:child_process";
import {mkdtemp,readFile,writeFile,mkdir,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import assert from "node:assert/strict";
const browser=process.argv[2],out=process.argv[3],base="http://127.0.0.1:8768";
assert.ok(browser&&out);
await mkdir(out,{recursive:true});
const profile=await mkdtemp(join(tmpdir(),"cga-r06-capture-"));
const proc=spawn(browser,["--headless","--no-sandbox","--disable-gpu","--disable-dev-shm-usage","--remote-debugging-port=0","--user-data-dir="+profile,"about:blank"],{stdio:"ignore"});
let ws;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
try{
 let port;
 for(let i=0;i<100&&!port;i++){try{port=(await readFile(join(profile,"DevToolsActivePort"),"utf8")).split("\n")[0];}catch{}if(!port)await sleep(100);}
 assert.ok(port,"DevTools port unavailable");
 const targets=await (await fetch("http://127.0.0.1:"+port+"/json/list")).json();
 const target=targets.find(x=>x.type==="page");assert.ok(target);
 ws=new WebSocket(target.webSocketDebuggerUrl);
 await new Promise((resolve,reject)=>{ws.addEventListener("open",resolve,{once:true});ws.addEventListener("error",reject,{once:true});});
 let id=0;const pending=new Map();
 ws.addEventListener("message",ev=>{const m=JSON.parse(String(ev.data)),p=pending.get(m.id);if(!p)return;pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);});
 const send=(method,params={})=>new Promise((resolve,reject)=>{const key=++id,timer=setTimeout(()=>{pending.delete(key);reject(Error("CDP timeout "+method));},20000);pending.set(key,{resolve,reject,timer});ws.send(JSON.stringify({id:key,method,params}));});
 await send("Page.enable");await send("Network.enable");await send("Network.setCacheDisabled",{cacheDisabled:true});
 const manifest=[];
 async function visit(page,width,theme,capture){
  await send("Emulation.setDeviceMetricsOverride",{width,height:900,deviceScaleFactor:1,mobile:false});
  const url=base+"/"+page+"?width="+width+"&theme="+theme+"&capture="+capture;
  const nav=await send("Page.navigate",{url});assert.ok(!nav.errorText,nav.errorText);
  let report;
  for(let i=0;i<300;i++){
   const r=await send("Runtime.evaluate",{expression:"location.href=== "+JSON.stringify(url)+" && document.body?.dataset.report || ''",returnByValue:true});
   if(r.result?.value){report=JSON.parse(r.result.value);break;}await sleep(100);
  }
  assert.ok(report,"fixture report missing "+url);assert.equal(report.status,"pass",JSON.stringify(report));assert.equal(report.width,width);assert.equal(report.theme,theme);
  return report;
 }
 for(const theme of ["dark","light"])for(const width of [320,390,768,1180,1440]){
  const testReport=await visit("qa-cgm20-composer.html",width,theme,"test");
  console.log("CGM20_BROWSER "+JSON.stringify(testReport));
  for(const [page,state] of [["qa-r06-mailbox.html","list"],["qa-r06-mailbox.html","reader"],["qa-cgm20-composer.html","composer"],["qa-r06-mailbox.html","settings"],...["leads-list","leads-detail","signature","attachments","gallery","links","notification"].map(state=>["qa-i00-visual-scenes.html",state])]){
   const report=await visit(page,width,theme,state);
   const shot=await send("Page.captureScreenshot",{format:"png",captureBeyondViewport:false,fromSurface:true});
   const bytes=Buffer.from(shot.data,"base64"),name=state+"-"+width+"-"+theme+".png";
   assert.equal(bytes.readUInt32BE(16),width);assert.equal(bytes.readUInt32BE(20),900);assert.ok(bytes.length>1000,"empty capture");
   await writeFile(join(out,name),bytes);manifest.push({name,width,theme,state,bytes:bytes.length,report});console.log("R06_CAPTURE "+name+" "+bytes.length);
  }
 }
 await writeFile(join(out,"manifest.json"),JSON.stringify({sha:process.env.GITHUB_SHA||null,synthetic:true,screenshots:manifest},null,2));
}finally{ws?.close();proc.kill();await sleep(300);await rm(profile,{recursive:true,force:true,maxRetries:5});}
