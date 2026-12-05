// Share UI; server remains the authority for access, quotas and expiry.
export const SHARE_PREFIX="https://compartir.christianarleo.com/descargar/";
export const SHARE_DAYS=Object.freeze([0,1,3,7,15,30]);
export function shareSlug(name){
 return String(name||"").normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\.pdf$/i,"").replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,64).replace(/-+$/g,"")||"documento";
}
export function parseShareName(value){
 const input=String(value||"").trim();
 const slug=input.startsWith(SHARE_PREFIX)?input.slice(SHARE_PREFIX.length):input;
 if(slug.length>64||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))throw Error("Ingresá un nombre o URL de CGA Share: letras minúsculas, números y guiones (máximo 64 caracteres), sin parámetros ni token.");
 return slug;
}
export function canShare(row){
 return Boolean(row&&["general","personalizado","otro"].includes(row.library_kind)&&row.mime==="application/pdf"&&!row.library_archived&&row.scan_status==="clean"&&row.scan_sha===row.sha&&(row.library_expires_at==null||Date.parse(row.library_expires_at)>Date.now()));
}
const make=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
let active=false;
function modal(title,build){
 if(active)return Promise.resolve(null);
 return new Promise(resolve=>{
  const previous=document.activeElement,d=make("dialog"),form=make("form"),h=make("h2",title),actions=make("div");
  d.className="cgaGlassForm cgaFormControls cgaAdminDialog";h.id="cgaShareDialogTitle";d.setAttribute("aria-labelledby",h.id);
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
 configure:({name,slug,expiresAt=null})=>modal("Generar enlace",({form,button,finish})=>{
  form.append(make("p",name));
  const label=make("label","Nombre o URL personalizada"),field=make("input");field.id="cgaShareName";label.htmlFor=field.id;field.value=slug;field.required=true;field.maxLength=180;
  const preview=make("p");preview.className="cgaMeta";preview.style.overflowWrap="anywhere";
  const durationLabel=make("label","Vigencia del enlace"),days=make("select");days.id="cgaShareDays";durationLabel.htmlFor=days.id;
  const temporary=expiresAt!==null,deadline=temporary?Date.parse(expiresAt):Infinity;
  for(const n of [0,30,15,7,3,1]){if(temporary&&n!==0&&Date.now()+n*86400000+60000>deadline)continue;const opt=make("option",n===0?(temporary?"Hasta que venza el archivo":"Indefinido"):n===1?"1 día":n+" días");opt.value=String(n);days.append(opt);}days.value=temporary?"0":"7";
  const note=make("p","El enlace es privado para quien tenga su URL completa. Máximo 10 descargas; la vigencia del archivo original no cambia."+(temporary?" Este archivo vence el "+new Date(deadline).toLocaleString("es-PE")+".":""));note.className="cgaMeta";
  const error=make("p");error.setAttribute("role","alert");
  const update=()=>{try{preview.textContent=SHARE_PREFIX+parseShareName(field.value);error.textContent="";}catch{preview.textContent=SHARE_PREFIX+"…";}};
  field.oninput=update;update();
  form.append(label,field,preview,durationLabel,days,note,error);
  button("Cancelar").onclick=()=>finish(null);
  const submit=button("Generar enlace",true);submit.type="submit";
  form.onsubmit=e=>{e.preventDefault();try{finish({slug:parseShareName(field.value),days:Number(days.value)});}catch(err){error.textContent=err.message;}};
  return()=>{field.focus();field.select();};
 }),
 copy:(url)=>modal("Enlace generado",({form,button,finish})=>{
  const field=make("textarea");field.value=url;field.readOnly=true;field.rows=4;field.setAttribute("aria-label","URL privada generada");
  const status=make("p","Copiando enlace…");status.setAttribute("role","status");
  const note=make("p","Guardá la URL completa. No se volverá a mostrar; para recuperarla deberás rotar el enlace.");note.className="cgaMeta";
  form.append(field,status,note);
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
 const name=row.library_title||row.name,config=await dialog.configure({name,slug:shareSlug(name),expiresAt:row.library_expires_at??null});
 if(config===null||!stillCurrent())return false;
 const slug=parseShareName(config.slug),days=config.days;
 if(!SHARE_DAYS.includes(days))throw Error("Vigencia inválida.");
 const url=await service.sharePDF(row.id,{slug,days});
 if(!stillCurrent())return false;
 onIssued();
 await dialog.copy(url);
 return true;
}
