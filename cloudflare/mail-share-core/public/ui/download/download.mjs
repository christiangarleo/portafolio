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
async function run(){
 stop();reset();const controller=new AbortController();active=controller;const started=performance.now();
 const slug=slugFromPath(location.pathname),token=tokenFromHash(location.hash);
 try{history.replaceState(null,"",location.pathname);if(!slug||!token)throw Error("invalid");
 const r=await fetch("/api/redeem",{method:"POST",credentials:"omit",headers:{"Content-Type":"application/json"},body:JSON.stringify({token,slug}),cache:"no-store",redirect:"error",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(30000)])});
 const d=await pdfBytes(r);if(active!==controller)return;blobUrl=URL.createObjectURL(new Blob([d.bytes],{type:"application/pdf"}));fallback.href=blobUrl;fallback.download=d.filename;fallback.click();
 const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches,remaining=reduced?0:Math.max(0,minVisualMs-(performance.now()-started));
 progress.style.setProperty("--settle-ms",remaining+"ms");progress.classList.add("is-ready");progressLabel.textContent="Descarga iniciada…";
 await waitVisual(remaining,controller.signal);
 if(active!==controller)return;fallback.hidden=false;initiated();
 }catch{if(active===controller)failure();}finally{if(active===controller)active=null;}
}
addEventListener('hashchange',()=>{if(location.hash)run();});
addEventListener('pagehide',()=>{stop();clear();});addEventListener('pageshow',e=>{if(e.persisted){stop();reset();failure();}});
run();
