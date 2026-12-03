import {normalizeSlug} from "/ui/admin/slug-policy.mjs";
import {MAX,checkLink,fileName} from "/ui/client.mjs";
const el=id=>document.getElementById(id),form=el("form"),status=el("status"),list=el("list"),button=el("create");
let busy=false;
const message={disabled:"Servicio deshabilitado.",forbidden:"Sesión no autorizada. Volvé a ingresar.",limit:"Límite operativo alcanzado.",invalid:"Documento o nombre inválido.",unavailable:"Operación no disponible."};
function preview(){const s=normalizeSlug(el("slug").value);el("slug-preview").textContent=s?location.origin+"/descargar/"+s:"Ingresá un nombre para el enlace.";}
el("slug").oninput=preview;el("pdf").onchange=()=>{if(!el("slug").value&&el("pdf").files[0])el("slug").value=normalizeSlug(el("pdf").files[0].name.replace(/\.pdf$/i,""));preview();};preview();
function clear(){el("result").hidden=true;el("link").value="";el("expiry").textContent="";}
async function api(action,body={},headers={"Content-Type":"application/json"}){
 const r=await fetch("/admin/share/api/"+action,{method:"POST",credentials:"same-origin",headers,body:headers["Content-Type"]==="application/pdf"?body:JSON.stringify(body),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(30000)});
 if(r.status===403){location.replace("/admin/share/");throw Error("Sesión vencida.");}
 if(!r.ok){let d={};try{d=await r.json();}catch{}throw Error(message[d.status]||"No se pudo completar la operación.");}
 return r.json();
}
function display(d,slug){const u=checkLink(d.link,location.origin,slug);el("link").value=u;el("expiry").textContent="Vence: "+new Date(d.item.expires).toLocaleString("es-PE");el("result").hidden=false;el("link").focus();el("link").select();}
async function refresh(){
 const d=await api("list");if(d.status!=="ok"||!Array.isArray(d.items))throw Error("Respuesta inválida.");list.replaceChildren();form.hidden=false;
 for(const item of d.items){
  const card=document.createElement("article"),label=document.createElement("strong"),info=document.createElement("p"),revoke=document.createElement("button");
  label.textContent=item.filename;info.textContent="Vence: "+new Date(item.expires).toLocaleString("es-PE")+" · Solicitudes: "+item.requests+"/10 · "+item.slug;card.append(label,info);
  if(item.requests<10){const field=document.createElement("input"),caption=document.createElement("label"),rotate=document.createElement("button");field.value=item.slug;field.maxLength=96;caption.textContent="Nombre del nuevo enlace";caption.append(field);rotate.type="button";rotate.textContent="Generar nuevo enlace";rotate.onclick=()=>action(async()=>{const s=normalizeSlug(field.value);if(!s)throw Error("Nombre inválido.");if(!confirm("¿Invalidar el enlace anterior?"))return;display(await api("rotate",{id:item.id,slug:s}),s);status.textContent="Nuevo enlace creado.";await refresh();});card.append(caption,rotate,document.createTextNode(" "));}
  revoke.type="button";revoke.textContent="Revocar y eliminar copia";revoke.onclick=()=>action(async()=>{if(!confirm("¿Revocar esta copia?"))return;await api("revoke",{id:item.id});clear();await refresh();status.textContent="Enlace revocado.";});card.append(revoke);list.append(card);
 }
 if(!d.items.length)list.textContent="Sin copias compartidas.";
}
async function action(fn){if(busy)return;busy=true;button.disabled=true;try{await fn();}catch(e){status.textContent=e.message||"No disponible.";}finally{busy=false;button.disabled=false;}}
form.onsubmit=e=>{e.preventDefault();action(async()=>{const f=el("pdf").files[0],s=normalizeSlug(el("slug").value),days=el("days").value;if(!f||f.size<16||f.size>MAX||!s||!el("own").checked)throw Error("Seleccioná un PDF propio de hasta 5 MiB y un nombre.");clear();status.textContent="Creando enlace…";const d=await api("create",f,{"Content-Type":"application/pdf","X-Own-Document":"true","X-Filename":fileName(f.name),"X-Document-Slug":s,"X-Expiry-Days":days});display(d,s);form.reset();preview();status.textContent="Enlace creado. Copialo ahora.";await refresh();});};
el("copy").onclick=async()=>{try{await navigator.clipboard.writeText(el("link").value);status.textContent="Enlace copiado.";}catch{el("link").select();status.textContent="Copiá el enlace seleccionado.";}};addEventListener("pagehide",clear);
action(async()=>{await refresh();status.textContent="Sesión verificada."});

el("logout").onclick=()=>action(async()=>{await api("logout");clear();location.replace("/admin/share/");});
