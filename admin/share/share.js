import {createClient} from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.57.0/+esm";
import {normalizeSlug,personalizeLink} from "./slug-policy.mjs?v=1";
const base="https://gprhevdotoykofrxbufv.supabase.co",key="sb_publishable_vTBBhrnC-kevNf9AJeZiyw_zGG4AB_I";
const sb=createClient(base,key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
const el=id=>document.getElementById(id),status=el("status"),form=el("form"),create=el("create"),list=el("list");
let busy=false;
function previewSlug(){const slug=normalizeSlug(el("slug").value);el("slug-preview").textContent=slug?"christianarleo.com/descargar/?documento="+slug:"Ingresá un nombre para el enlace.";}
el("slug").oninput=previewSlug;
el("pdf").onchange=()=>{if(!el("slug").value&&el("pdf").files[0])el("slug").value=normalizeSlug(el("pdf").files[0].name.replace(/\.pdf$/i,""));previewSlug();};
previewSlug();
const msg={disabled:"Servicio deshabilitado.",share_limit:"Límite de cinco copias alcanzado. Revocá una copia anterior.",invalid_pdf:"PDF inválido o demasiado grande.",cleanup_pending:"El enlace fue revocado; la eliminación de la copia sigue pendiente.",upload_in_progress:"La carga está en curso; volvé a revisar más tarde.",forbidden:"Sesión no autorizada.",upload_failed:"No se pudo completar la carga."};
async function api(action,input={}){
 const {data:{session},error}=await sb.auth.getSession();if(error||!session)throw Error("Iniciá sesión desde CGA Mail.");
 const r=await fetch(base+"/functions/v1/portfolio-crm-share?action="+action,{method:"POST",headers:{Authorization:"Bearer "+session.access_token,apikey:key,"Content-Type":"application/json"},body:JSON.stringify(input),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(30000)});
 const d=await r.json();if(!r.ok)throw Error(msg[d.status]||"No se pudo completar la operación.");return d;
}
const b64=bytes=>{let result="";for(let i=0;i<bytes.length;i+=24576)result+=btoa(String.fromCharCode(...bytes.subarray(i,i+24576)));return result;};
async function refresh(){
 const d=await api("list");form.hidden=!d.enabled;list.replaceChildren();
 for(const item of d.items||[]){
  const card=document.createElement("article"),label=document.createElement("strong"),info=document.createElement("p"),button=document.createElement("button");
  label.textContent=item.filename;info.textContent=(item.status==="ready"&&Date.parse(item.expires_at)<=Date.now()?"Vencido":({ready:"Disponible",pending:"Carga pendiente",revoked:"Revocado"}[item.status]||"No disponible"))+" · Vence: "+new Date(item.expires_at).toLocaleString("es-PE")+" · Solicitudes: "+item.redemptions+"/10";
  button.type="button";button.textContent=item.status==="revoked"?"Reintentar limpieza":"Revocar y eliminar copia";
  button.onclick=async()=>{if(busy||!confirm("¿Revocar este enlace y eliminar únicamente su copia de intercambio?"))return;busy=true;button.disabled=true;try{await api("revoke",{id:item.id});el("result").hidden=true;el("link").value="";status.textContent="Enlace revocado.";await refresh();}catch(e){status.textContent=e.message;}finally{busy=false;button.disabled=false;}};
  card.append(label,info);
  if(d.enabled&&item.status==="ready"&&Date.parse(item.expires_at)>Date.now()&&item.redemptions<10){
   const slugInput=document.createElement("input"),slugLabel=document.createElement("label");slugInput.type="text";slugInput.maxLength=96;slugInput.value=normalizeSlug(item.filename.replace(/\.pdf$/i,""));slugLabel.textContent="Nombre del nuevo enlace";slugLabel.append(slugInput);card.append(slugLabel);
   const rotate=document.createElement("button");rotate.type="button";rotate.textContent="Generar nuevo enlace";
   rotate.onclick=async()=>{const slug=normalizeSlug(slugInput.value);if(!slug){status.textContent="Ingresá un nombre válido.";return;}if(busy||!confirm("¿Generar un enlace nuevo? El anterior dejará de servir. No cambia el vencimiento ni el cupo."))return;busy=true;rotate.disabled=true;
    try{const result=await api("rotate",{id:item.id});
     el("link").value=personalizeLink(result.link,slug);el("expiry").textContent="Vence: "+new Date(result.expires_at).toLocaleString("es-PE");el("result").hidden=false;status.textContent="Nuevo enlace generado. Copialo ahora.";el("link").scrollIntoView({block:"center"});el("link").focus();el("link").select();
    }catch(e){status.textContent=e.message;}finally{busy=false;rotate.disabled=false;}
   };card.append(rotate,document.createTextNode(" "));
  }
  card.append(button);list.append(card);
 }
 if(!d.items?.length)list.textContent="Sin copias compartidas.";
 if(d.cleanup_ok===false){const warning=document.createElement("p");warning.textContent="Hay copias vencidas pendientes de limpieza; se volverá a intentar.";list.append(warning);}
 if(!d.enabled)status.textContent="Servicio deshabilitado. No se crean ni descargan enlaces.";
}
form.onsubmit=async e=>{
 e.preventDefault();if(busy)return;const slug=normalizeSlug(el("slug").value);if(!slug){status.textContent="Ingresá un nombre válido.";return;}const file=el("pdf").files[0];if(!file||file.size<1||file.size>5*1024*1024||!el("own").checked){status.textContent="Seleccioná un PDF propio de hasta 5 MiB.";return;}
 busy=true;create.disabled=true;el("result").hidden=true;el("link").value="";status.textContent="Creando enlace…";
 try{const d=await api("create",{own:true,days:Number(el("days").value),filename:file.name,b64:b64(new Uint8Array(await file.arrayBuffer()))});
  el("link").value=personalizeLink(d.link,slug);el("expiry").textContent="Vence: "+new Date(d.expires_at).toLocaleString("es-PE");el("result").hidden=false;status.textContent="Enlace creado. Copialo y pegalo en el correo.";form.reset();previewSlug();await refresh();
 }catch(e){status.textContent=e.message;}finally{busy=false;create.disabled=false;}
};
el("copy").onclick=async()=>{try{await navigator.clipboard.writeText(el("link").value);status.textContent="Enlace copiado.";}catch{el("link").select();status.textContent="Copiá el enlace seleccionado.";}};
try{const {data:{user},error}=await sb.auth.getUser();if(error||!user)throw Error("Iniciá sesión desde CGA Mail.");await refresh();if(!form.hidden)status.textContent="Sesión verificada.";}catch(e){status.textContent=e.message;}