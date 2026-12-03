import {slugFromPath,tokenFromHash,pdfBytes} from "/ui/client.mjs";
const el=id=>document.getElementById(id),title=el("title"),status=el("status"),fallback=el("fallback"),loading=el("loading"),contacts=el("contact-options"),mark=el("success-mark"),followup=el("followup"),eyebrow=el("eyebrow");
let blobUrl=null;
function clear(){if(blobUrl)URL.revokeObjectURL(blobUrl);blobUrl=null;fallback.hidden=true;fallback.removeAttribute("href");fallback.removeAttribute("download");}
function failure(){clear();loading.hidden=true;mark.hidden=true;followup.hidden=true;contacts.hidden=false;title.textContent="Enlace no disponible.";status.textContent="El enlace venció, fue revocado o no está disponible. Podés solicitarme uno nuevo por el canal que prefieras.";eyebrow.textContent="Documento compartido · PDF";}
function initiated(){loading.hidden=true;contacts.hidden=true;mark.hidden=false;followup.hidden=false;title.textContent="Gracias por tu tiempo.";status.textContent="Quedo atento a tus comentarios. Si te parece oportuno, podemos coordinar una reunión para conversar con mayor detalle.";eyebrow.textContent="Documento compartido · Descarga iniciada";title.closest(".copy").dataset.download="initiated";fallback.classList.add("retry");fallback.lastChild.textContent=" ¿No se descargó? Volver a descargar.";}
async function run(){
 const slug=slugFromPath(location.pathname),token=tokenFromHash(location.hash);
 try{history.replaceState(null,"",location.pathname);if(!slug||!token)throw Error("invalid");
 const r=await fetch("/api/redeem",{method:"POST",credentials:"omit",headers:{"Content-Type":"application/json"},body:JSON.stringify({token,slug}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(30000)});
 const d=await pdfBytes(r);blobUrl=URL.createObjectURL(new Blob([d.bytes],{type:"application/pdf"}));fallback.href=blobUrl;fallback.download=d.filename;fallback.hidden=false;fallback.click();initiated();
 }catch{failure();}
}
addEventListener("pagehide",clear);addEventListener("pageshow",e=>{if(e.persisted)failure();});
run();
