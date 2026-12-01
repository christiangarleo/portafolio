import {createClient} from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.57.0/+esm";
const base="https://gprhevdotoykofrxbufv.supabase.co",key="sb_publishable_vTBBhrnC-kevNf9AJeZiyw_zGG4AB_I";
const sb=createClient(base,key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
const el=id=>document.getElementById(id),status=el("status"),form=el("form"),create=el("create"),list=el("list");
let busy=false;
const msg={disabled:"Servicio deshabilitado.",share_limit:"La única prueba permitida ya fue reservada.",invalid_pdf:"PDF inválido o demasiado grande.",cleanup_pending:"El enlace fue revocado; la eliminación de la copia sigue pendiente.",upload_in_progress:"La carga está en curso; volvé a revisar más tarde.",forbidden:"Sesión no autorizada.",upload_failed:"No se pudo completar la carga."};
async function api(action,input={}){
 const {data:{session},error}=await sb.auth.getSession();if(error||!session)throw Error("Iniciá sesión desde CGA Mail.");
 const r=await fetch(base+"/functions/v1/portfolio-crm-share-browser-qa?action="+action,{method:"POST",headers:{Authorization:"Bearer "+session.access_token,apikey:key,"Content-Type":"application/json"},body:JSON.stringify(input),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(30000)});
 const d=await r.json();if(!r.ok)throw Error(msg[d.status]||"No se pudo completar la operación.");return d;
}
const b64=bytes=>{let result="";for(let i=0;i<bytes.length;i+=24576)result+=btoa(String.fromCharCode(...bytes.subarray(i,i+24576)));return result;};
async function refresh(){
 const d=await api("list");form.hidden=!d.enabled||Boolean(d.items?.length);list.replaceChildren();
 for(const item of d.items||[]){
  const card=document.createElement("article"),label=document.createElement("strong"),info=document.createElement("p"),button=document.createElement("button");
  label.textContent=item.filename;info.textContent=({ready:"Disponible",pending:"Carga pendiente",revoked:"Revocado"}[item.status]||"No disponible")+" · Vence: "+new Date(item.expires_at).toLocaleString("es-PE")+" · Solicitudes: "+item.redemptions+"/10";
  button.type="button";button.textContent=item.status==="revoked"?"Reintentar limpieza":"Revocar y eliminar copia";
  button.onclick=async()=>{if(busy||!confirm("¿Revocar este enlace y eliminar únicamente su copia de intercambio?"))return;busy=true;button.disabled=true;try{await api("revoke",{id:item.id});el("result").hidden=true;el("link").value="";status.textContent="Enlace revocado.";await refresh();}catch(e){status.textContent=e.message;}finally{busy=false;button.disabled=false;}};
  card.append(label,info,button);list.append(card);
 }
 if(!d.items?.length)list.textContent="Sin copias compartidas.";
 if(!d.enabled)status.textContent="Servicio deshabilitado. No se crean ni descargan enlaces.";
}
form.onsubmit=async e=>{
 e.preventDefault();if(busy)return;if(!el("own").checked){status.textContent="Confirmá la prueba.";return;}
 busy=true;create.disabled=true;el("result").hidden=true;el("link").value="";status.textContent="Creando enlace…";
 try{const d=await api("create",{own:true,days:1,filename:"CGA-MAIL-05.3-QA.pdf",b64:"JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC9LaWRzIFszIDAgUl0gL0NvdW50IDEgPj4KZW5kb2JqCjMgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCA0MDAgMTYwXSAvUmVzb3VyY2VzIDw8IC9Gb250IDw8IC9GMSA0IDAgUiA+PiA+PiAvQ29udGVudHMgNSAwIFIgPj4KZW5kb2JqCjQgMCBvYmoKPDwgL1R5cGUgL0ZvbnQgL1N1YnR5cGUgL1R5cGUxIC9CYXNlRm9udCAvSGVsdmV0aWNhID4+CmVuZG9iago1IDAgb2JqCjw8IC9MZW5ndGggNjAgPj4Kc3RyZWFtCkJUIC9GMSAyMCBUZiAzNiAxMDAgVGQgKENHQSBNQUlMIDA1LjMgLSBTWU5USEVUSUMgUUEpIFRqIEVUCmVuZHN0cmVhbQplbmRvYmoKeHJlZgowIDYKMDAwMDAwMDAwMCA2NTUzNSBmIAowMDAwMDAwMDA5IDAwMDAwIG4gCjAwMDAwMDAwNTggMDAwMDAgbiAKMDAwMDAwMDExNSAwMDAwMCBuIAowMDAwMDAwMjQxIDAwMDAwIG4gCjAwMDAwMDAzMTEgMDAwMDAgbiAKdHJhaWxlcgo8PCAvU2l6ZSA2IC9Sb290IDEgMCBSID4+CnN0YXJ0eHJlZgo0MjAKJSVFT0YK"});
  if(!/^https:\/\/christianarleo\.com\/descargar-qa\/#t=[A-Za-z0-9_-]{43}$/.test(d.link))throw Error("Respuesta inválida.");
  el("link").value=d.link;el("expiry").textContent="Vence: "+new Date(d.expires_at).toLocaleString("es-PE");el("result").hidden=false;status.textContent="Enlace creado. Copialo y probalo en una ventana privada. No lo publiques.";form.reset();await refresh();
 }catch(e){status.textContent=e.message;}finally{busy=false;create.disabled=false;}
};
el("copy").onclick=async()=>{try{await navigator.clipboard.writeText(el("link").value);status.textContent="Enlace copiado.";}catch{el("link").select();status.textContent="Copiá el enlace seleccionado.";}};
try{const {data:{user},error}=await sb.auth.getUser();if(error||!user)throw Error("Iniciá sesión desde CGA Mail.");await refresh();if(!form.hidden)status.textContent="Sesión verificada.";}catch(e){status.textContent=e.message;}