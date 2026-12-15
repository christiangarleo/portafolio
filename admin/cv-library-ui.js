import { canShare, ownCVWithoutScan, issueCatalogLink, shareDialog, accessSlug, copyText, SHARE_PREFIX, shareUsage } from "./share-ui.js?v=9-own-cv";
import { ACCEPT_FILES } from "./document-service.js?v=12-own-cv";
import {normalizeFileTags} from "./file-preferences.mjs?v=1";
import {canPreviewPDF} from "./resource-picker.mjs?v=2";
// UI for the private CV catalog. No portal publishing or sending in phase one.
export function mountCVLibrary({library,el,notice,onCount,refreshUses=null,getUses=()=>null}){
 let rows=[],preferences=new Map(),generation=0,busy=false,loaded=false,shareGeneration=0,shareRows=[];
 const form=el("libraryForm"),status=el("libraryStatus"),target=el("libraryRows"),save=el("librarySave");
 const make=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
 const state={pending:"Pendiente de verificación",clean:"Disponible",infected:"Bloqueado",error:"Error de verificación"};
 function message(text){status.textContent=text;}
 function open(value=true){form.hidden=!value;el("libraryNew").setAttribute("aria-expanded",String(value));if(value)el("libraryTitle").focus();else{form.reset();el("libraryPdf").accept=el("libraryKind").value==="otro"?ACCEPT_FILES:".pdf,application/pdf";}}
 function render(){
  target.replaceChildren();
  const query=el("librarySearch").value.trim().toLocaleLowerCase(),view=el("libraryView").value;
  if(!loaded){target.append(make("p","Cargando biblioteca…","cgaMeta"));return;}
  const matches=r=>[r.library_title,r.name,r.library_kind].some(v=>String(v||"").toLocaleLowerCase().includes(query));
  const groups=[["permanent","Indefinidos",r=>!r.library_archived&&r.library_expires_at==null],["temporary","Temporales",r=>!r.library_archived&&r.library_expires_at!=null],["archived","Archivados",r=>r.library_archived]];
  for(const [kind,label,include] of groups){
   if(view!==kind&&(view!=="all"||kind==="archived"))continue;
   const section=make("section",undefined,"cgaLibrarySection"),filtered=rows.filter(r=>include(r)&&matches(r));
   section.append(make("h2",label+" ("+filtered.length+")"));
   if(!filtered.length)section.append(make("p",query?"Sin coincidencias.":"No hay documentos en esta sección.","cgaMeta"));
   for(const row of filtered){
    const expired=row.library_expires_at!=null&&Date.parse(row.library_expires_at)<=Date.now();
   const article=make("article",undefined,"item cgaLibraryDocument"),title=make("strong",row.library_title),meta=make("small",row.name+" · "+(row.size<1048576?Math.ceil(row.size/1024)+" KiB":(row.size/1048576).toFixed(2)+" MiB")),tags=make("div"),fileTags=make("div",undefined,"cgaFileTags"),actions=make("div",undefined,"row"),pref=preferences.get(row.id)||{favorite:false,tags:[]};
   for(const tag of [row.library_kind==="general"?"CV general":row.library_kind==="personalizado"?"CV personalizado":"Otro documento",expired?"Vencido · limpieza pendiente":ownCVWithoutScan(row)?"CV propio · sin escaneo antivirus":state[row.scan_status]||"No disponible",row.library_expires_at==null?"Indefinido":"Vence "+new Date(row.library_expires_at).toLocaleString("es-PE"),row.library_archived?"Archivado":null].filter(Boolean))tags.append(make("span",tag,"pill"));
   const btn=(label,fn)=>{const b=make("button",label);b.type="button";b.addEventListener("click",()=>run(fn));actions.append(b);return b;};
   if(typeof library.setFavorite==="function"){const star=make("button",pref.favorite?"★":"☆","cgaLibraryFavorite");star.type="button";star.dataset.cgaIconOnly="star";star.title=pref.favorite?"Quitar de favoritos":"Agregar a favoritos";star.setAttribute("aria-label",star.title);star.setAttribute("aria-pressed",String(pref.favorite===true));star.addEventListener("click",()=>run(async()=>{const g=generation,saved=await library.setFavorite(row.id,!pref.favorite);if(g!==generation)return;preferences.set(row.id,saved);render();}));article.append(star);}
   if(Array.isArray(pref.tags)&&pref.tags.length)fileTags.textContent="Etiquetas: "+pref.tags.join(" · ");
   if(typeof library.setTags==="function")btn("Etiquetas",async()=>{const g=generation,value=await window.CGADialog.edit("Etiquetas separadas por coma",Array.isArray(pref.tags)?pref.tags.join(", "):"");if(value===null||g!==generation)return;const saved=await library.setTags(row.id,normalizeFileTags(value));if(g===generation){preferences.set(row.id,saved);render();}});
   if(typeof library.previewPDF==="function"&&canPreviewPDF(row))btn("Vista previa",async()=>{const g=generation,blob=await library.previewPDF(row.id);if(g!==generation)return;const url=URL.createObjectURL(blob),dialog=make("dialog",undefined,"cgaPdfPreviewDialog"),heading=make("h2",row.library_title||row.name),frame=make("iframe"),close=make("button","Cerrar");frame.title="Vista previa de "+(row.library_title||row.name);frame.src=url;frame.referrerPolicy="no-referrer";close.type="button";close.addEventListener("click",()=>dialog.close());dialog.setAttribute("aria-label","Vista previa PDF");dialog.append(heading,frame,close);document.body.append(dialog);dialog.addEventListener("close",()=>{URL.revokeObjectURL(url);dialog.remove();},{once:true});dialog.showModal();try{await library.markRecent?.(row.id);}catch{} });
   const down=btn("Descargar",async()=>{const g=generation;const file=await library.download(row.id);if(g!==generation)return;try{const saved=await library.markRecent?.(row.id);if(saved)preferences.set(row.id,saved);}catch{}const url=URL.createObjectURL(file.blob);try{const a=make("a");a.href=url;a.download=file.name;document.body.append(a);a.click();a.remove();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}});
   down.disabled=expired||row.scan_status!=="clean"||row.scan_sha!==row.sha;
   if(typeof library.sharePDF==="function"){
    const share=btn("Generar enlace",async()=>{const g=generation;if(await issueCatalogLink({row,service:library,stillCurrent:()=>g===generation&&article.isConnected,onIssued:()=>notice("Enlace generado. No se envió correo.")}))await refreshShares();});
    share.disabled=!canShare(row);
   }
   btn("Renombrar",async()=>{const g=generation;const value=await window.CGADialog.edit("Nombre del documento",row.library_title);if(value===null||g!==generation)return;await library.edit(row.id,{title:value});if(g===generation)await refresh();});
   const uses=getUses(row.id);
   const usage=make("details"),summary=make("summary",uses===null?"Usos: sin verificar":uses.length===1?"1 solicitud asignada":uses.length+" solicitudes asignadas");
   usage.append(summary);
   if(uses===null)usage.append(make("p","Actualizá la biblioteca para consultar las asignaciones."));
   else if(!uses.length)usage.append(make("p","Sin asignaciones vigentes."));
   else for(const item of uses)usage.append(make("p",item.company_name+" · "+item.role_name));
   btn(row.library_archived?"Restaurar":"Archivar",async()=>{const g=generation;
    if(!row.library_archived&&!await window.CGADialog.confirm("¿Archivar este documento? No estará disponible para nuevas selecciones; su permanencia y enlaces existentes no cambian."))return;
    if(g!==generation)return;await library.edit(row.id,{archived:!row.library_archived});if(g===generation)await refresh();
   });
   article.append(title,tags,fileTags,meta);if(row.library_kind!=="otro"&&row.library_expires_at==null)article.append(usage);article.append(actions);section.append(article);
   }
   target.append(section);
  }
 }
 function renderShares(){
  const target=el("libraryShareRows");if(!target)return;
  target.replaceChildren();
  if(!shareRows.length){target.append(make("p","No hay enlaces activos de tu biblioteca.","cgaMeta"));return;}
  for(const item of shareRows){
   const article=make("article",undefined,"item"),source=rows.find(r=>r.id===item.file_id);
   const access=item.access||"private",clean=access!=="private",usage=shareUsage(item);
   article.append(make("strong",source?.library_title||item.filename),make("p",clean?SHARE_PREFIX+item.slug:item.slug),make("span",access==="public"?"Público":access==="protected"?"Protegido":"Privado con token","pill"),make("p",(item.expires===null?"Sin vencimiento":"Vence "+new Date(item.expires).toLocaleString("es-PE"))+" · "+usage.label,"cgaMeta"));
   const actions=make("div",undefined,"row");
   const btn=(label,fn)=>{const b=make("button",label);b.type="button";b.addEventListener("click",()=>run(fn));actions.append(b);return b;};
   if(clean&&!usage.exhausted)btn("Copiar URL",async()=>{if(await copyText(SHARE_PREFIX+item.slug))notice("URL copiada.");else await shareDialog.copy({url:SHARE_PREFIX+item.slug,access,existing:true});});
   if(usage.exhausted)article.append(make("p","Este enlace histórico agotó sus usos. Modificá su URL o modalidad para habilitar una opción sin tope acumulado; no se reactiva automáticamente.","cgaShareWarning"));
   const rotate=btn(usage.exhausted?"Renovar enlace":"Modificar URL",async()=>{
    const g=generation,sg=shareGeneration;
    const config=await shareDialog.configure({name:source?.library_title||item.filename,slug:item.slug,defaultAccess:usage.exhausted&&access==="private"?"protected":access,rotation:true,currentExpires:item.expires,allowSame:access==="public"&&usage.exhausted});
    if(config===null||g!==generation||sg!==shareGeneration)return;
    const url=await library.rotateShare(item.id,accessSlug(config.slug,config.access),config.access);if(g!==generation||sg!==shareGeneration)return;
    await shareDialog.copy(url);await refreshShares();
   });
   rotate.disabled=!source||(!(source.scan_status==="clean"&&source.scan_sha===source.sha)&&!ownCVWithoutScan(source))||(source.library_expires_at!=null&&Date.parse(source.library_expires_at)<=Date.now());
   btn("Revocar",async()=>{const g=generation,sg=shareGeneration;if(!await window.CGADialog.confirm("¿Revocar definitivamente este enlace? El PDF original no se eliminará.")||g!==generation||sg!==shareGeneration)return;await library.revokeShare(item.id);if(g===generation&&sg===shareGeneration){notice("Enlace revocado.");await refreshShares();}});
   article.classList.add("cgaShareGrant");article.append(actions);target.append(article);
  }
 }
 async function refreshShares(){
  const target=el("libraryShareRows"),status=el("libraryShareStatus");
  if(!target||!status||typeof library.listShares!=="function")return;
  const g=generation,sg=++shareGeneration;
  target.replaceChildren();status.textContent="Consultando enlaces…";shareRows=[];
  try{const result=await library.listShares();if(g!==generation||sg!==shareGeneration)return;shareRows=result.items;const q=result.quota;status.textContent=q?`${q.active}/${q.maxActive} enlaces activos · ${q.issued}/${q.maxIssues} emisiones en 24 h${q.nextIssueAt?` · Próxima emisión desde ${new Date(q.nextIssueAt).toLocaleString("es-PE")}`:""}`:"";renderShares();}
  catch(e){if(g!==generation||sg!==shareGeneration)return;status.textContent=e.message||"Enlaces no disponibles.";}
 }
 async function refresh(){
  const g=++generation;message("Consultando biblioteca…");
  try{const result=await library.list();if(g!==generation)return;rows=result;let preferenceWarning="";try{preferences=typeof library.listFilePreferences==="function"?await library.listFilePreferences():new Map();}catch{preferences=new Map();preferenceWarning="Biblioteca disponible; favoritos y etiquetas no se pudieron cargar.";}if(g!==generation)return;loaded=true;onCount(rows.filter(r=>!r.library_archived&&r.library_expires_at==null&&["general","personalizado"].includes(r.library_kind)).length);render();message(preferenceWarning);await refreshShares();}
  catch(e){if(g!==generation)return;rows=[];loaded=false;onCount(null);target.replaceChildren();message(e.message||"Biblioteca no disponible.");}
 }
 async function run(fn){if(busy)return;busy=true;save.disabled=true;const g=generation;try{await fn();}catch(e){if(g===generation)notice(e.message||"No se pudo completar la operación.",true);}finally{busy=false;save.disabled=false;}}
 el("libraryNew").onclick=()=>{if(!busy)open(form.hidden);};
 el("libraryCancel").onclick=()=>{if(!busy)open(false);};
 el("librarySearch").oninput=render;el("libraryView").onchange=render;
 const syncType=()=>{el("libraryPdf").accept=el("libraryKind").value==="otro"?ACCEPT_FILES:".pdf,application/pdf";};el("libraryKind").onchange=syncType;syncType();
 el("libraryReload").onclick=()=>run(refreshUses||refresh);
 el("libraryShareReload").onclick=()=>run(refreshShares);
 form.onsubmit=e=>{e.preventDefault();if(!el("libraryOwn").checked)return;run(async()=>{
  const g=generation,result=await library.upload(el("libraryPdf").files[0],el("libraryTitle").value,el("libraryKind").value,Number(el("libraryRetention").value));
  if(g!==generation)return;open(false);await refresh();
  if(result.existing)notice(result.archived?"Este archivo ya existe en Archivados.":"Este archivo ya existe; no se creó otra copia.");
  else notice(ownCVWithoutScan(result)?"CV propio registrado. Podés generar un enlace; se comprobará la integridad del PDF sin antivirus.":"Documento registrado. Disponible cuando termine la verificación.");
 });};
 return {refresh,open,clear(){generation++;shareGeneration++;rows=[];shareRows=[];loaded=false;el("libraryShareRows")?.replaceChildren();el("libraryShareStatus").textContent="";library.clear();target.replaceChildren();message("");open(false);el("librarySearch").value="";el("libraryView").value="all";onCount(null);}};
}
