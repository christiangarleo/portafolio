import {normalizeSlug} from "/ui/admin/slug-policy.mjs";
import {MAX,checkLink,fileName} from "/ui/client.mjs";
const el=id=>document.getElementById(id),form=el("form"),status=el("status"),list=el("list"),button=el("create"),pdf=el("pdf"),drop=el("dropzone"),dialog=el("rotate-dialog");
let busy=false,autoSlug="",rotation=null;
const message={disabled:"Servicio deshabilitado.",forbidden:"Sesión no autorizada. Volvé a ingresar.",limit:"Límite operativo alcanzado.",conflict:"Nombre ocupado o sin cambios. Para renovar un enlace público, elegí un nombre diferente.",invalid:"Documento o nombre inválido.",unavailable:"Operación no disponible."};
function notify(text,error=false){status.textContent=text;status.dataset.error=String(error);}
function preview(){const s=normalizeSlug(el("slug").value);el("slug-preview").textContent=s?"/descargar/"+s:"";}
function fileDisplay(){const f=pdf.files[0];el("file-label").textContent=f?f.name:"Arrastrá tu PDF o seleccioná un archivo";el("file-meta").textContent=f?(f.size>=1048576?(f.size/1048576).toFixed(2)+" MiB":Math.ceil(f.size/1024)+" KiB")+" · Seleccioná otro para cambiar":"PDF únicamente";}
function selected(){const f=pdf.files[0];if(f&&(!/\.pdf$/i.test(f.name)||f.size<16||f.size>MAX)){pdf.value="";fileDisplay();notify("Seleccioná un PDF válido de hasta 5 MiB.",true);return;}if(f&&(!el("slug").value||el("slug").value===autoSlug)){autoSlug=normalizeSlug(f.name.replace(/\.pdf$/i,""));el("slug").value=autoSlug;}fileDisplay();preview();}
el("slug").oninput=preview;pdf.onchange=selected;preview();
const hasFiles=e=>Array.from(e.dataTransfer?.types||[]).includes("Files");
document.addEventListener("dragover",e=>{if(hasFiles(e))e.preventDefault();});
document.addEventListener("drop",e=>{if(hasFiles(e))e.preventDefault();});
drop.addEventListener("dragover",e=>{if(!hasFiles(e))return;e.preventDefault();e.dataTransfer.dropEffect=busy?"none":"copy";drop.dataset.drag="true";});
drop.addEventListener("dragleave",e=>{if(!drop.contains(e.relatedTarget))delete drop.dataset.drag;});
drop.addEventListener("drop",e=>{e.preventDefault();delete drop.dataset.drag;if(busy)return;const files=e.dataTransfer.files;if(files.length!==1){notify("Arrastrá un solo PDF.",true);return;}try{const dt=new DataTransfer();dt.items.add(files[0]);pdf.files=dt.files;selected();}catch{notify("Seleccioná el PDF con el botón de archivo.",true);}});
function clear(){el("result").hidden=true;el("link").value="";el("expiry").textContent="";}
async function api(action,body={},headers={"Content-Type":"application/json"}){
 const r=await fetch("/admin/share/api/"+action,{method:"POST",credentials:"same-origin",headers,body:headers["Content-Type"]==="application/pdf"?body:JSON.stringify(body),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(30000)});
 if(r.status===403){location.replace("/admin/share/");throw Error("Sesión vencida.");}
 if(!r.ok){let d={};try{d=await r.json();}catch{}throw Error(message[d.status]||"No se pudo completar la operación.");}
 return r.json();
}
function display(d,slug){const u=checkLink(d.link,location.origin,slug,d.item.access||"private");el("link").value=u;el("expiry").textContent=d.item.expires===null?"Sin vencimiento · hasta revocación o límite de usos":"Vence: "+new Date(d.item.expires).toLocaleString("es-PE");if(d.item.access==="protected"){if(!/^[a-f0-9]{32}$/.test(d.code||""))throw Error("Código no disponible.");el("expiry").textContent+=" · Código de acceso (guardalo ahora): "+d.code;}el("result").hidden=false;el("link").focus();el("link").select();}
const ns="http://www.w3.org/2000/svg";
function icon(path){const svg=document.createElementNS(ns,"svg");svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");const p=document.createElementNS(ns,"path");p.setAttribute("d",path);svg.append(p);return svg;}
function iconButton(text,path,danger=false){const b=document.createElement("button");b.type="button";b.className="icon"+(danger?" danger":"");b.title=text;b.setAttribute("aria-label",text);b.append(icon(path));return b;}
const dateFormat=new Intl.DateTimeFormat("es-PE",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"});
async function refresh(){
 const d=await api("list");if(d.status!=="ok"||!Array.isArray(d.items))throw Error("Respuesta inválida.");list.replaceChildren();form.hidden=d.referenceOnly===true;el("reference-only").hidden=d.referenceOnly!==true;el("shares-title").textContent=d.referenceOnly===true?"Enlaces compartidos":"Copias compartidas";el("count").textContent=d.items.length+" / "+(d.quota?.maxActive??20);el("table-head").hidden=!d.items.length;
 for(const item of d.items){
  const card=document.createElement("article"),doc=document.createElement("div"),label=document.createElement("strong"),slug=document.createElement("small"),date=document.createElement("time"),uses=document.createElement("span"),actions=document.createElement("div");
  card.className="share-row";doc.className="doc";label.textContent=item.filename;slug.textContent=item.slug+" · "+(item.access==="public"?"Público":item.access==="protected"?"Protegido":"Privado");doc.append(label,slug);
  date.className="date";if(item.expires===null){date.textContent="Sin vencimiento";}else{const expires=new Date(item.expires);if(Number.isFinite(expires.getTime())){date.dateTime=expires.toISOString();date.textContent=dateFormat.format(expires);date.title=expires.toLocaleString("es-PE");}else date.textContent="Fecha no disponible";}uses.className="requests";uses.textContent=item.downloadLimit===null?String(item.requests):item.requests+"/10";uses.setAttribute("aria-label",item.downloadLimit===null?item.requests+" descargas":item.requests+" de 10 solicitudes");actions.className="row-actions";
  if(item.access==="public"||item.access==="protected"){const copyLink=iconButton("Copiar URL","M8 8h12v12H8zM4 16V4h12");copyLink.onclick=async()=>{try{await navigator.clipboard.writeText(location.origin+"/"+item.slug);notify("URL copiada.");}catch{notify("No se pudo copiar la URL.",true);}};actions.append(copyLink);}
  if(item.downloadLimit===null||item.requests<10){const rotate=iconButton("Generar nuevo enlace","M20 4v6h-6m5.5 0A8 8 0 1 0 20 15");rotate.onclick=()=>{if(busy)return;rotation=item;el("rotate-slug").value=item.slug;dialog.showModal();el("rotate-slug").focus();el("rotate-slug").select();};actions.append(rotate);}
  const revoke=iconButton(d.referenceOnly===true?"Revocar enlace":"Revocar y eliminar copia","M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v6m4-6v6",true);revoke.onclick=()=>action(async()=>{if(!confirm(d.referenceOnly===true?"¿Revocar este enlace? El documento original no se elimina.":"¿Revocar esta copia?"))return;await api("revoke",{id:item.id});clear();await refresh();notify("Enlace revocado.");});actions.append(revoke);card.append(doc,date,uses,actions);list.append(card);
 }
 if(!d.items.length){const empty=document.createElement("div"),caption=document.createElement("span");empty.className="empty";caption.textContent=d.referenceOnly===true?"Sin enlaces compartidos.":"Sin copias compartidas.";empty.append(icon("M6 3h9l4 4v14H6zM14 3v5h5M9 12h6m-6 4h6"),caption);list.append(empty);}
}
async function action(fn){if(busy)return;busy=true;button.disabled=true;el("rotate-submit").disabled=true;try{await fn();}catch(e){notify(e.message||"No disponible.",true);}finally{busy=false;button.disabled=false;el("rotate-submit").disabled=false;}}
el("rotate-cancel").onclick=()=>dialog.close();dialog.addEventListener("close",()=>{rotation=null;});
el("rotate-form").onsubmit=e=>{e.preventDefault();const item=rotation,s=normalizeSlug(el("rotate-slug").value);if(!item||!s){el("rotate-slug").setCustomValidity("Nombre inválido.");el("rotate-slug").reportValidity();return;}if(busy)return;dialog.close();action(async()=>{display(await api("rotate",{id:item.id,slug:s}),s);notify("Nuevo enlace creado.");await refresh();});};
el("rotate-slug").oninput=()=>el("rotate-slug").setCustomValidity("");
form.onsubmit=e=>{e.preventDefault();action(async()=>{const f=pdf.files[0],s=normalizeSlug(el("slug").value),days=el("days").value;if(!f||f.size<16||f.size>MAX||!s||!el("own").checked)throw Error("Seleccioná un PDF propio de hasta 5 MiB y un nombre.");clear();notify("Creando enlace…");const d=await api("create",f,{"Content-Type":"application/pdf","X-Own-Document":"true","X-Filename":fileName(f.name),"X-Document-Slug":s,"X-Expiry-Days":days});display(d,s);form.reset();autoSlug="";fileDisplay();preview();notify("Enlace creado. Copialo ahora.");await refresh();});};
el("copy").onclick=async()=>{try{await navigator.clipboard.writeText(el("link").value);notify("Enlace copiado.");}catch{el("link").select();notify("Copiá el enlace seleccionado.");}};addEventListener("pagehide",clear);
action(async()=>{await refresh();notify("Sesión verificada.");});
el("logout").onclick=()=>action(async()=>{await api("logout");clear();location.replace("/admin/share/");});
