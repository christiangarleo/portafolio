import {slugFromPath,tokenFromHash,pdfBytes} from "/ui/client.mjs";
const el=id=>document.getElementById(id),title=el("title"),status=el("status"),fallback=el("fallback"),loading=el("loading"),contacts=el("contact-options"),mark=el("success-mark"),followup=el("followup"),eyebrow=el("eyebrow");
let blobUrl=null,active=null;
const minVisualMs=1800,progress=loading.querySelector(".loading"),progressLabel=loading.querySelector(".loading-label");
function waitVisual(ms,signal){return new Promise(resolve=>{if(ms<=0||signal.aborted){resolve();return;}const timer=setTimeout(done,ms);function done(){clearTimeout(timer);signal.removeEventListener("abort",done);resolve();}signal.addEventListener("abort",done,{once:true});});}
function stop(){active?.abort();active=null;}
function reset(){clear();delete title.closest('.copy').dataset.download;fallback.classList.remove('retry');fallback.lastChild.textContent='Descargar PDF';loading.hidden=false;progress.classList.remove("is-ready");progressLabel.textContent="Preparando la descarga…";mark.hidden=true;followup.hidden=true;contacts.hidden=true;title.textContent='Preparando tu documento.';status.textContent='Estamos preparando el enlace. Tu descarga debería comenzar automáticamente.';eyebrow.textContent='Documento compartido · PDF';}
function clear(){if(blobUrl)URL.revokeObjectURL(blobUrl);blobUrl=null;fallback.hidden=true;fallback.removeAttribute("href");fallback.removeAttribute("download");}
function failure(){clear();loading.hidden=true;mark.hidden=true;followup.hidden=true;contacts.hidden=false;title.textContent="Enlace no disponible.";status.textContent="El enlace venció, fue revocado o no está disponible. Podés solicitarme uno nuevo por el canal que prefieras.";eyebrow.textContent="Documento compartido · PDF";}
function initiated(){loading.hidden=true;contacts.hidden=true;mark.hidden=false;followup.hidden=false;title.textContent="Gracias por tu tiempo.";status.textContent="Quedo atento a tus comentarios. Si te parece oportuno, podemos coordinar una reunión para conversar con mayor detalle.";eyebrow.textContent="Documento compartido · Descarga iniciada";title.closest(".copy").dataset.download="initiated";fallback.classList.add("retry");fallback.lastChild.textContent=" ¿No se descargó? Volver a descargar.";}
async function run(clean=null){
 stop();reset();const controller=new AbortController();active=controller;const started=performance.now();
 const slug=clean?.slug??slugFromPath(location.pathname),token=tokenFromHash(location.hash);
 try{history.replaceState(null,"",location.pathname);if(!slug||(!clean&&!token))throw Error("invalid");
 const r=await fetch(clean?"/api/clean-redeem":"/api/redeem",{method:"POST",credentials:"omit",headers:{"Content-Type":"application/json"},body:JSON.stringify(clean?{slug,code:clean.code}:{token,slug}),cache:"no-store",redirect:"error",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(30000)])});
 const d=await pdfBytes(r);if(active!==controller)return;blobUrl=URL.createObjectURL(new Blob([d.bytes],{type:"application/pdf"}));fallback.href=blobUrl;fallback.download=d.filename;fallback.click();
 const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches,remaining=reduced?0:Math.max(0,minVisualMs-(performance.now()-started));
 progress.style.setProperty("--settle-ms",remaining+"ms");progress.classList.add("is-ready");progressLabel.textContent="Descarga iniciada…";
 await waitVisual(remaining,controller.signal);
 if(active!==controller)return;fallback.hidden=false;initiated();
 }catch{if(active===controller)failure();}finally{if(active===controller)active=null;}
}
addEventListener('hashchange',()=>{if(location.hash)run();});
addEventListener('pagehide',()=>{stop();clear();});addEventListener('pageshow',e=>{if(e.persisted){stop();reset();failure();}});
async function cleanPage(){
 stop();reset();const slug=location.pathname.slice(1);
 if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)||slug.length>64||location.hash){failure();return;}
 try{
  const r=await fetch("/api/clean-info",{method:"POST",credentials:"omit",headers:{"Content-Type":"application/json"},body:JSON.stringify({slug}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error("unavailable");const info=await r.json();
  if(info.status!=="ok"||!["public","protected"].includes(info.access))throw Error("unavailable");
  loading.hidden=true;title.textContent="Tu documento está listo.";status.textContent=info.access==="protected"?"Ingresá el código de acceso que recibiste para descargar el PDF.":"Seleccioná Descargar PDF para recibir el documento.";
  const form=document.createElement("form");form.className="load-wrap";form.setAttribute("aria-label","Descargar documento");
  let code=null;
  if(info.access==="protected"){
   const label=document.createElement("label");label.textContent="Código de acceso";code=document.createElement("input");code.type="password";code.autocomplete="off";code.required=true;code.maxLength=32;code.minLength=32;code.pattern="[a-fA-F0-9]{32}";code.spellcheck=false;code.style.cssText="font:inherit;padding:12px;background:var(--soft);border:1px solid var(--line);color:var(--fg);width:100%";label.append(code);form.append(label);
  }
  const button=document.createElement("button");button.className="primary";button.type="submit";button.textContent="Descargar PDF";form.append(button);
  loading.after(form);
  form.addEventListener("submit",async e=>{e.preventDefault();button.disabled=true;const supplied=code?code.value.trim().toLowerCase():null;if(code)code.value="";form.hidden=true;await run({slug,code:supplied});if(!blobUrl&&form.isConnected){form.hidden=false;button.disabled=false;status.textContent="No se pudo descargar. Verificá el código o solicitá un enlace nuevo.";if(code)code.focus();}});
 }catch{failure();}
}
if(slugFromPath(location.pathname))run();else cleanPage();
