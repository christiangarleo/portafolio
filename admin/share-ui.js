// Share UI; server remains the authority for access, quotas and expiry.
export const SHARE_ORIGIN="https://compartir.christianarleo.com";
export const SHARE_PREFIX=SHARE_ORIGIN+"/";
const LEGACY_PREFIX=SHARE_PREFIX+"descargar/";
export const SHARE_ACCESS=Object.freeze(["public","protected","private"]);
const RESERVED=new Set(["admin","api","ui","theme","assets","descargar","robots","favicon","cdn-cgi"]);
export const SHARE_DAYS=Object.freeze([0,1,3,7,15,30]);
export function shareSlug(name){
 return String(name||"").normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\.pdf$/i,"").replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,64).replace(/-+$/g,"")||"documento";
}
export function parseShareName(value){
 const input=String(value||"").trim();
 const slug=input.startsWith(LEGACY_PREFIX)?input.slice(LEGACY_PREFIX.length):input.startsWith(SHARE_PREFIX)?input.slice(SHARE_PREFIX.length):input;
 if(slug.length>64||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))throw Error("Ingresá un nombre o URL de CGA Share: letras minúsculas, números y guiones (máximo 64 caracteres), sin parámetros ni token.");
 return slug;
}
export function accessSlug(value,access){const slug=parseShareName(value);if(!SHARE_ACCESS.includes(access)||(access!=="private"&&RESERVED.has(slug)))throw Error("Nombre reservado o modalidad inválida. Elegí otro nombre.");return slug;}
// Catalog classification is immutable for authenticated users; inbound attachments have no catalog kind.
export function ownCVWithoutScan(row){
 return Boolean(row&&["general","personalizado"].includes(row.library_kind)&&row.mime==="application/pdf"&&row.scan_status==="pending"&&row.scan_sha==null&&/^[a-f0-9]{64}$/.test(row.sha||"")&&Number.isSafeInteger(row.size)&&row.size>=16&&row.size<=5*1048576);
}
export function canShare(row){
 return Boolean(row&&["general","personalizado","otro"].includes(row.library_kind)&&row.mime==="application/pdf"&&!row.library_archived&&((row.scan_status==="clean"&&row.scan_sha===row.sha)||ownCVWithoutScan(row))&&(row.library_expires_at==null||Date.parse(row.library_expires_at)>Date.now()));
}
// Legacy grants omit downloadLimit; clean/unlimited grants explicitly return null.
export function shareUsage(item){
 const unlimited=item.downloadLimit===null, exhausted=!unlimited&&item.requests>=10;
 return {unlimited,exhausted,label:unlimited?item.requests+" descargas · sin tope acumulado":exhausted?"Agotado · "+item.requests+"/10 usos":item.requests+"/10 usos"};
}
const make=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
let active=false;
function modal(title,build){
 if(active)return Promise.resolve(null);
 return new Promise(resolve=>{
  const previous=document.activeElement,d=make("dialog"),form=make("form"),h=make("h2",title),actions=make("div");
  d.className="cgaGlassForm cgaFormControls cgaAdminDialog cgaShareDialog";h.id="cgaShareDialogTitle";d.setAttribute("aria-labelledby",h.id);
  actions.className="cgaDialogActions";form.append(h);d.append(form);document.body.append(d);active=true;
  let result=null;
  const finish=value=>{result=value;d.close();};
  d.addEventListener("cancel",e=>{e.preventDefault();finish(null);});
  d.addEventListener("close",()=>{d.remove();active=false;if(previous?.isConnected&&!previous.disabled)previous.focus({preventScroll:true});resolve(result);},{once:true});
  const button=(text,primary=false)=>{const b=make("button",text);b.type="button";b.className="cgaFormButton"+(primary?" cgaDialogConfirm":"");actions.append(b);return b;};
  try{const ready=build({form,actions,button,finish});form.append(actions);d.showModal();ready?.();}
  catch{d.remove();active=false;resolve(null);}
 });
}
export async function copyText(text,clipboard=globalThis.navigator?.clipboard,fallback=null){
 try{if(clipboard?.writeText){await clipboard.writeText(text);return true;}}catch{}
 try{return Boolean(fallback?.());}catch{return false;}
}
export const shareDialog={
 configure:({name,slug,expiresAt=null,defaultAccess="private",rotation=false,currentExpires=null,allowSame=false})=>modal(rotation?"Modificar enlace":"Generar enlace",({form,button,finish})=>{
  form.append(make("p",name));
  const modeLabel=make("label","Modalidad de acceso"),mode=make("select");mode.id="cgaShareAccess";modeLabel.htmlFor=mode.id;
  for(const [value,text] of [["public","Público · URL limpia"],["protected","Protegido · URL limpia + código"],["private","Privado · URL con token"]]){const opt=make("option",text);opt.value=value;mode.append(opt);}mode.value=defaultAccess;
  const label=make("label","Nombre o URL personalizada"),field=make("input");field.id="cgaShareName";label.htmlFor=field.id;field.value=slug;field.required=true;field.maxLength=180;
  const preview=make("p");preview.className="cgaMeta";preview.style.overflowWrap="anywhere";
  const durationLabel=make("label","Vigencia del enlace"),days=make("select");days.id="cgaShareDays";durationLabel.htmlFor=days.id;
  const temporary=expiresAt!==null,deadline=temporary?Date.parse(expiresAt):Infinity;
  for(const n of [0,30,15,7,3,1]){if(temporary&&n!==0&&Date.now()+n*86400000+60000>deadline)continue;const opt=make("option",n===0?(temporary?"Hasta que venza el archivo":"Indefinido"):n===1?"1 día":n+" días");opt.value=String(n);days.append(opt);}days.value=temporary?"0":"7";
  const note=make("p");note.className="cgaMeta";
  const consentLabel=make("label"),consent=make("input");consent.type="checkbox";consentLabel.className="cgaShareConsent";const consentText=make("span","Autorizo que cualquiera que conozca o adivine la URL descargue el PDF.");consentLabel.append(consent,consentText);
  const error=make("p");error.setAttribute("role","alert");
  const update=()=>{const prefix=mode.value==="private"?LEGACY_PREFIX:SHARE_PREFIX;consentLabel.hidden=mode.value!=="public";consent.required=mode.value==="public";if(mode.value!=="public")consent.checked=false;const unlimited=mode.value!=="private"||(rotation?currentExpires===null:days.value==="0"&&!temporary);note.textContent=(unlimited?"Sin límite acumulado de descargas. Se aplican cuotas diarias de seguridad.":"Hasta 10 descargas en esta modalidad privada temporal.")+(rotation?" Se conserva el vencimiento.":" La vigencia del original no cambia.")+(mode.value==="public"?" Reutilizar una URL puede habilitar el nuevo documento a quien conserve la dirección anterior.":mode.value==="protected"?" El código de acceso se entrega por separado.":"")+(temporary&&!rotation?" El archivo vence el "+new Date(deadline).toLocaleString("es-PE")+".":"");try{preview.textContent=prefix+accessSlug(field.value,mode.value);error.textContent="";}catch{preview.textContent=prefix+"…";}};
  field.oninput=update;days.onchange=update;mode.onchange=()=>{consent.checked=false;update();};update();
  form.append(modeLabel,mode,label,field,preview);if(!rotation)form.append(durationLabel,days);form.append(note,consentLabel,error);
  button("Cancelar").onclick=()=>finish(null);
  const submit=button(rotation?"Confirmar modificación":"Generar enlace",true);submit.type="submit";
  form.onsubmit=e=>{e.preventDefault();try{const next=accessSlug(field.value,mode.value);if(mode.value==="public"&&!consent.checked)throw Error("Confirmá que autorizás el acceso público.");if(rotation&&defaultAccess==="public"&&mode.value==="public"&&next===slug&&!allowSame)throw Error("Elegí un nombre diferente para invalidar la dirección pública anterior.");finish({slug:next,days:Number(days.value),access:mode.value});}catch(err){error.textContent=err.message;}};
  return()=>{field.focus();field.select();};
 }),
 copy:(result)=>modal("Enlace generado",({form,button,finish})=>{
  const url=typeof result==="string"?result:result.url,access=typeof result==="string"?"private":result.access,existing=Boolean(result?.existing);
  const field=make("textarea");field.value=url;field.readOnly=true;field.rows=access==="private"?4:2;field.setAttribute("aria-label","URL generada");
  const status=make("p","Copiando enlace…");status.setAttribute("role","status");
  const note=make("p",access==="private"?"Guardá la URL completa. Para recuperarla deberás rotar el enlace.":access==="protected"?(existing?"Esta URL requiere el código que generaste anteriormente. Si no lo tenés, modificá el enlace para generar otro.":"Podés volver a copiar la URL desde Biblioteca. Guardá el código ahora: no se volverá a mostrar y no forma parte del enlace.") :"Podés volver a copiar esta URL desde Biblioteca. Cualquiera que la conozca puede descargar el documento.");note.className="cgaMeta";
  form.append(field,status,note);
  if(access==="protected"&&!existing){const label=make("label","Código de acceso (enviar por separado)"),code=make("input"),copyCode=make("button");code.readOnly=true;code.value=result.code;label.append(code);copyCode.type="button";copyCode.textContent="Copiar código";copyCode.onclick=async()=>{const ok=await copyText(result.code,globalThis.navigator?.clipboard,()=>{code.focus();code.select();return document.execCommand("copy");});status.textContent=ok?"Código copiado. Guardalo antes de cerrar.":"Seleccioná y copiá el código manualmente.";};form.append(label,copyCode);}
  const fallback=()=>{field.focus();field.select();return document.execCommand("copy");};
  const copy=()=>copyText(url,globalThis.navigator?.clipboard,fallback);
  button("Cerrar").onclick=()=>finish(false);
  const primary=button("Copiar y cerrar",true);
  primary.onclick=async()=>{primary.disabled=true;const ok=await copy();if(ok)finish(true);else{status.textContent="No se pudo copiar automáticamente. Seleccioná el enlace y usá Ctrl+C.";field.focus();field.select();primary.disabled=false;}};
  return()=>{field.focus();field.select();void copy().then(ok=>{if(status.isConnected)status.textContent=ok?"Enlace copiado al portapapeles.":"Seleccioná Copiar y cerrar para copiarlo; si el navegador lo bloquea, usá Ctrl+C.";});};
 })
};
export async function issueCatalogLink({row,service,dialog=shareDialog,stillCurrent=()=>true,onIssued=()=>{}}){
 if(!canShare(row)||typeof service?.sharePDF!=="function")throw Error("PDF no disponible para compartir.");
 const name=row.library_title||row.name,config=await dialog.configure({name,slug:shareSlug(name),expiresAt:row.library_expires_at??null,defaultAccess:row.library_kind==="general"?"public":"protected"});
 if(config===null||!stillCurrent())return false;
 const slug=config.access?accessSlug(config.slug,config.access):parseShareName(config.slug),days=config.days;
 if(!SHARE_DAYS.includes(days))throw Error("Vigencia inválida.");
 const url=await service.sharePDF(row.id,{slug,days,...(config.access?{access:config.access}:{})});
 if(!stillCurrent())return false;
 onIssued(url);
 await dialog.copy(url);
 return true;
}
