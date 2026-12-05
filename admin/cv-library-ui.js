import { canShare, issueCatalogLink } from "./share-ui.js?v=1";
// UI for the private CV catalog. No portal publishing or sending in phase one.
export function mountCVLibrary({library,el,notice,onCount,refreshUses=null,getUses=()=>null}){
 let rows=[],generation=0,busy=false,loaded=false,shareGeneration=0,shareRows=[];
 const form=el("libraryForm"),status=el("libraryStatus"),target=el("libraryRows"),save=el("librarySave");
 const make=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
 const state={pending:"Pendiente de verificación",clean:"Disponible",infected:"Bloqueado",error:"Error de verificación"};
 function message(text){status.textContent=text;}
 function open(value=true){form.hidden=!value;el("libraryNew").setAttribute("aria-expanded",String(value));if(value)el("libraryTitle").focus();else form.reset();}
 function render(){
  target.replaceChildren();
  const query=el("librarySearch").value.trim().toLocaleLowerCase(),archived=el("libraryArchived").checked;
  const filtered=rows.filter(r=>Boolean(r.library_archived)===archived&&[r.library_title,r.name,r.library_kind].some(v=>String(v||"").toLocaleLowerCase().includes(query)));
  if(!filtered.length){target.append(make("p",loaded?(query?"No hay coincidencias.":archived?"No hay CV archivados.":"Todavía no tenés CV en tu biblioteca."):"Cargando biblioteca…","cgaMeta"));return;}
  for(const row of filtered){
   const article=make("article",undefined,"item"),title=make("strong",row.library_title),meta=make("small",row.name+" · "+(row.size/1048576).toFixed(2)+" MiB"),tags=make("div"),actions=make("div",undefined,"row");
   for(const tag of [row.library_kind==="general"?"General":"Personalizado",state[row.scan_status]||"No disponible",row.library_archived?"Archivado":null].filter(Boolean))tags.append(make("span",tag,"pill"));
   const btn=(label,fn)=>{const b=make("button",label);b.type="button";b.addEventListener("click",()=>run(fn));actions.append(b);return b;};
   const down=btn("Descargar",async()=>{const g=generation;const file=await library.download(row.id);if(g!==generation)return;const url=URL.createObjectURL(file.blob);try{const a=make("a");a.href=url;a.download=file.name;document.body.append(a);a.click();a.remove();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}});
   down.disabled=row.scan_status!=="clean"||row.scan_sha!==row.sha;
   if(typeof library.sharePDF==="function"){
    const share=btn("Generar enlace",async()=>{const g=generation;if(await issueCatalogLink({row,service:library,dialog:window.CGADialog,stillCurrent:()=>g===generation&&article.isConnected,onIssued:()=>notice("Enlace generado. No se envió correo.")}))await refreshShares();});
    share.disabled=!canShare(row);
   }
   btn("Renombrar",async()=>{const g=generation;const value=await window.CGADialog.edit("Nombre del CV",row.library_title);if(value===null||g!==generation)return;await library.edit(row.id,{title:value});if(g===generation)await refresh();});
   const uses=getUses(row.id);
   const usage=make("details"),summary=make("summary",uses===null?"Usos: sin verificar":uses.length===1?"1 solicitud asignada":uses.length+" solicitudes asignadas");
   usage.append(summary);
   if(uses===null)usage.append(make("p","Actualizá la biblioteca para consultar las asignaciones."));
   else if(!uses.length)usage.append(make("p","Sin asignaciones vigentes."));
   else for(const item of uses)usage.append(make("p",item.company_name+" · "+item.role_name));
   btn(row.library_archived?"Restaurar":"Archivar",async()=>{const g=generation;
    if(!row.library_archived&&!await window.CGADialog.confirm("¿Archivar este CV? No estará disponible para nuevas selecciones. Las asignaciones existentes se conservan."))return;
    if(g!==generation)return;await library.edit(row.id,{archived:!row.library_archived});if(g===generation)await refresh();
   });
   article.append(title,tags,meta,usage,actions);target.append(article);
  }
 }
 function renderShares(){
  const target=el("libraryShareRows");if(!target)return;
  target.replaceChildren();
  if(!shareRows.length){target.append(make("p","No hay enlaces activos de tu biblioteca.","cgaMeta"));return;}
  for(const item of shareRows){
   const article=make("article",undefined,"item"),source=rows.find(r=>r.id===item.file_id);
   article.append(make("strong",source?.library_title||item.filename),make("p",item.slug),make("p",(item.expires===null?"Sin vencimiento":"Vence "+new Date(item.expires).toLocaleString("es-PE"))+" · "+item.requests+"/10 usos","cgaMeta"));
   const actions=make("div",undefined,"row");
   const btn=(label,fn)=>{const b=make("button",label);b.type="button";b.addEventListener("click",()=>run(fn));actions.append(b);return b;};
   const rotate=btn("Rotar enlace",async()=>{
    const g=generation,sg=shareGeneration;
    const slug=await window.CGADialog.edit("Nombre del enlace nuevo",item.slug);
    if(slug===null||g!==generation||sg!==shareGeneration)return;
    if(!await window.CGADialog.confirm("¿Invalidar el enlace anterior y generar otro con los mismos usos y vencimiento?")||g!==generation||sg!==shareGeneration)return;
    const url=await library.rotateShare(item.id,slug);if(g!==generation||sg!==shareGeneration)return;
    await window.CGADialog.edit("Enlace rotado (copialo ahora)",url);await refreshShares();
   });
   rotate.disabled=item.requests>=10||!source||source.scan_status!=="clean"||source.scan_sha!==source.sha;
   btn("Revocar",async()=>{const g=generation,sg=shareGeneration;if(!await window.CGADialog.confirm("¿Revocar definitivamente este enlace? El PDF original no se eliminará.")||g!==generation||sg!==shareGeneration)return;await library.revokeShare(item.id);if(g===generation&&sg===shareGeneration){notice("Enlace revocado.");await refreshShares();}});
   article.append(actions);target.append(article);
  }
 }
 async function refreshShares(){
  const target=el("libraryShareRows"),status=el("libraryShareStatus");
  if(!target||!status||typeof library.listShares!=="function")return;
  const g=generation,sg=++shareGeneration;
  target.replaceChildren();status.textContent="Consultando enlaces…";shareRows=[];
  try{const items=await library.listShares();if(g!==generation||sg!==shareGeneration)return;shareRows=items;status.textContent="";renderShares();}
  catch(e){if(g!==generation||sg!==shareGeneration)return;status.textContent=e.message||"Enlaces no disponibles.";}
 }
 async function refresh(){
  const g=++generation;message("Consultando biblioteca…");
  try{const result=await library.list();if(g!==generation)return;rows=result;loaded=true;onCount(rows.filter(r=>!r.library_archived).length);render();message("");await refreshShares();}
  catch(e){if(g!==generation)return;rows=[];loaded=false;onCount(null);target.replaceChildren();message(e.message||"Biblioteca no disponible.");}
 }
 async function run(fn){if(busy)return;busy=true;save.disabled=true;const g=generation;try{await fn();}catch(e){if(g===generation)notice(e.message||"No se pudo completar la operación.",true);}finally{busy=false;save.disabled=false;}}
 el("libraryNew").onclick=()=>{if(!busy)open(form.hidden);};
 el("libraryCancel").onclick=()=>{if(!busy)open(false);};
 el("librarySearch").oninput=render;el("libraryArchived").onchange=render;
 el("libraryReload").onclick=()=>run(refreshUses||refresh);
 if(el("libraryShareReload"))el("libraryShareReload").onclick=()=>run(refreshShares);
 form.onsubmit=e=>{e.preventDefault();if(!el("libraryOwn").checked)return;run(async()=>{
  const g=generation,result=await library.upload(el("libraryPdf").files[0],el("libraryTitle").value,el("libraryKind").value);
  if(g!==generation)return;open(false);await refresh();
  if(result.existing)notice(result.archived?"Este PDF ya existe en Archivados.":"Este PDF ya existe; no se creó otra copia.");
  else notice("CV registrado. Disponible cuando termine la verificación.");
 });};
 return {refresh,open,clear(){generation++;shareGeneration++;rows=[];shareRows=[];loaded=false;el("libraryShareRows")?.replaceChildren();if(el("libraryShareStatus"))el("libraryShareStatus").textContent="";library.clear();target.replaceChildren();message("");open(false);el("librarySearch").value="";el("libraryArchived").checked=false;onCount(null);}};
}
