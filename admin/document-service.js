import {FILE_BUCKET,FILE_MAX,FILE_UUID,IMAGE_TYPES,fileName,fileDigest,checkFileBytes,verifyFileBytes,validateFileDescriptor} from "./mail-format.js?v=4";
import {normalizeFileTags} from "./file-preferences.mjs?v=1";
import {canPreviewPDF} from "./resource-picker.mjs?v=2";
export const ACCEPT_FILES=".pdf,.png,.jpg,.jpeg,.gif,.webp,.txt,.zip,.docx,.xlsx,.pptx",ACCEPT_IMAGES=".png,.jpg,.jpeg,.gif,.webp";
const titleOf=value=>{const s=String(value||"").trim();if(!s||s.length>140||/[\x00-\x1f\x7f]/.test(s))throw Error("Ingresá un nombre de hasta 140 caracteres.");return s;};
export function createDocumentService({sb,actor}){
 const table="portfolio_crm_files",cols="id,name,mime,size,sha,reusable,scan_status,scan_sha,library_kind,library_title,library_archived,library_retention_days,library_expires_at,created_at",urls=new Map();let epoch=0,previewBytes=0;
 function owner(){const id=actor();if(!FILE_UUID.test(id||""))throw Error("Sesión no autorizada.");return id;}
 function guard(id,g){if(actor()!==id||epoch!==g)throw Error("Sesión modificada.");}
 function descriptor(row,d){return validateFileDescriptor({id:row.id,name:row.name,mime:row.mime,size:row.size,sha:row.sha,d});}
 async function get(id){const u=owner(),g=epoch;if(!FILE_UUID.test(id))throw Error("Archivo inválido.");const r=await sb.from(table).select(cols).eq("user_id",u).eq("id",id).maybeSingle();guard(u,g);if(r.error||!r.data)throw Error("Archivo no disponible.");descriptor(r.data,"a");return r.data;}
 async function list(){const u=owner(),g=epoch;const r=await sb.from(table).select(cols).eq("user_id",u).eq("reusable",true).order("created_at",{ascending:false}).limit(100);guard(u,g);if(r.error)throw Error("No se pudo consultar la biblioteca.");return (r.data||[]).filter(x=>IMAGE_TYPES.includes(x.mime));}
 function availableAttachment(row){return row.library_expires_at==null&&row.scan_status==="clean"&&row.scan_sha===row.sha&&!row.library_archived;}
 async function listAttachments(){const u=owner(),g=epoch;const r=await sb.from(table).select(cols).eq("user_id",u).order("created_at",{ascending:false}).limit(200);guard(u,g);if(r.error)throw Error("No se pudo consultar la biblioteca.");return (r.data||[]).filter(availableAttachment);}
 async function selectAttachment(id){const row=await get(id);if(!availableAttachment(row))throw Error("Archivo archivado o no aprobado por el antivirus.");return row;}
 async function listDocuments(){const u=owner(),g=epoch;const r=await sb.from(table).select(cols).eq("user_id",u).not("library_kind","is",null).order("created_at",{ascending:false}).limit(200);guard(u,g);if(r.error)throw Error("No se pudo consultar la biblioteca.");return r.data||[];}
 async function listCV(){return (await listDocuments()).filter(r=>["general","personalizado"].includes(r.library_kind)&&r.library_expires_at==null);}
 async function listShareable(){return (await listDocuments()).filter(r=>r.mime==="application/pdf"&&!r.library_archived&&r.scan_status==="clean"&&r.scan_sha===r.sha&&(r.library_expires_at==null||Date.parse(r.library_expires_at)>Date.now()));}
 async function listFilePreferences(){const u=owner(),g=epoch;const r=await sb.from("portfolio_crm_file_preferences").select("file_id,favorite,tags,last_used_at,updated_at").eq("user_id",u).order("last_used_at",{ascending:false}).limit(500);guard(u,g);if(r.error)throw Error("No se pudieron consultar las preferencias de archivos.");return new Map((r.data||[]).map(x=>[x.file_id,{favorite:x.favorite===true,tags:Array.isArray(x.tags)?x.tags:[],last_used_at:x.last_used_at,updated_at:x.updated_at}]));}
 async function saveFilePreference(id,patch){const u=owner(),g=epoch;if(!FILE_UUID.test(id||""))throw Error("Archivo inválido.");const read=await sb.from("portfolio_crm_file_preferences").select("favorite,tags,last_used_at").eq("user_id",u).eq("file_id",id).maybeSingle();guard(u,g);if(read.error)throw Error("No se pudieron consultar las preferencias del archivo.");const current=read.data||{};const row={user_id:u,file_id:id,favorite:patch.favorite??current.favorite??false,tags:patch.tags??current.tags??[],last_used_at:patch.last_used_at??current.last_used_at??null,updated_at:new Date().toISOString()};const saved=await sb.from("portfolio_crm_file_preferences").upsert(row,{onConflict:"user_id,file_id"}).select("file_id,favorite,tags,last_used_at,updated_at").single();guard(u,g);if(saved.error||saved.data?.file_id!==id)throw Error("No se pudieron guardar las preferencias del archivo.");return {favorite:saved.data.favorite,tags:saved.data.tags||[],last_used_at:saved.data.last_used_at,updated_at:saved.data.updated_at};}
 async function setFavorite(id,value){if(typeof value!=="boolean")throw Error("Estado de favorito inválido.");return saveFilePreference(id,{favorite:value});}
 async function setTags(id,value){return saveFilePreference(id,{tags:normalizeFileTags(value)});}
 async function markRecent(id){return saveFilePreference(id,{last_used_at:new Date().toISOString()});}
 async function previewPDF(id){const u=owner(),g=epoch,row=await get(id);guard(u,g);if(!canPreviewPDF(row))throw Error("Vista previa no disponible: el PDF debe estar verificado, vigente y pesar hasta 5 MiB.");const key=u+"/"+id;const object=await sb.storage.from(FILE_BUCKET).download(key);guard(u,g);if(object.error||!object.data||object.data.size!==row.size)throw Error("PDF no disponible.");const bytes=new Uint8Array(await object.data.arrayBuffer());await verifyFileBytes(bytes,descriptor(row,"a"));guard(u,g);return new Blob([bytes],{type:"application/pdf"});}
 async function findCV(u,g,sha){const r=await sb.from(table).select(cols).eq("user_id",u).eq("sha",sha).not("library_kind","is",null).maybeSingle();guard(u,g);if(r.error)throw Error("No se pudo comprobar si el CV ya existe.");return r.data;}
 async function store(file,{reusable=false,catalog=null}={}){
  const u=owner(),g=epoch;if(!file||file.size<1||file.size>FILE_MAX)throw Error("Archivo no admitido (máximo 5 MiB).");
  const {name,mime}=fileName(file.name);
  if(reusable&&!IMAGE_TYPES.includes(mime))throw Error("Seleccioná una imagen.");
  if(catalog&&(reusable||!["general","personalizado","otro"].includes(catalog.kind)||(catalog.kind!=="otro"&&mime!=="application/pdf")||![0,1,3,7,15,30].includes(catalog.days)))throw Error("Tipo de documento, formato o permanencia inválidos.");
  const bytes=new Uint8Array(await file.arrayBuffer());checkFileBytes(bytes,mime);const sha=await fileDigest(bytes);guard(u,g);
  let row=!reusable?await findCV(u,g,sha):null,existing=Boolean(row);
  if(row&&!catalog&&row.library_expires_at!=null)throw Error("Un documento temporal no puede usarse como adjunto tradicional.");
  if(row&&catalog&&(row.library_kind!==catalog.kind||(row.library_retention_days??0)!==catalog.days))throw Error("El mismo archivo ya existe con otra clasificación o permanencia. No se creará otra copia ni se cambiará su vencimiento.");
  if(row&&!catalog&&row.library_archived)throw Error("El PDF ya está archivado en la biblioteca. Reactivalo antes de adjuntarlo.");
  if(!row){
   const draft={id:crypto.randomUUID(),user_id:u,name,mime,size:bytes.length,sha,reusable,...(catalog?{library_kind:catalog.kind,library_title:titleOf(catalog.title),library_retention_days:catalog.days===0?null:catalog.days}:{})};
   descriptor(draft,"a");const r=await sb.from(table).insert(draft);guard(u,g);
   if(r.error){if(!catalog||r.error.code!=="23505")throw Error("No se pudo registrar el archivo.");row=await findCV(u,g,sha);if(!row)throw Error("No se pudo recuperar el registro duplicado.");existing=true;}
   else row={...draft,scan_status:"pending",library_archived:false};
  }
  if(row.size!==bytes.length)throw Error("El documento no coincide con el registro existente.");
  if(catalog&&(row.library_kind!==catalog.kind||(row.library_retention_days??0)!==catalog.days))throw Error("El archivo ya existe con otra clasificación o permanencia.");
  if(row.library_expires_at!=null&&Date.parse(row.library_expires_at)<=Date.now())throw Error("Este documento temporal venció; esperá su limpieza.");
  if(row.scan_status==="pending"){
   const object=await sb.storage.from(FILE_BUCKET).upload(u+"/"+row.id,new Blob([bytes],{type:mime}),{upsert:false,contentType:mime,cacheControl:"0"});guard(u,g);
   if(object.error){const conflict=String(object.error.statusCode||object.error.status||"")==="409"||object.error.error==="Duplicate";if(!existing||!conflict)throw Error("No se confirmó la carga. El registro incompleto no podrá enviarse.");}
  }
  return {...row,existing,archived:row.library_archived};
 }
 async function upload(file,reusable=false){return store(file,{reusable});}
 async function uploadCV(file,title,kind){return uploadDocument(file,title,kind,0);}
 async function uploadDocument(file,title,kind,days=0){titleOf(title);return store(file,{catalog:{title,kind,days}});}
 async function editCV(id,patch){const u=owner(),g=epoch;if(!FILE_UUID.test(id))throw Error("Documento inválido.");const change={};if(Object.hasOwn(patch,"title"))change.library_title=titleOf(patch.title);if(Object.hasOwn(patch,"archived")){if(typeof patch.archived!=="boolean")throw Error("Estado inválido.");change.library_archived=patch.archived;}const r=await sb.from(table).update(change).eq("user_id",u).eq("id",id).not("library_kind","is",null).select("id").single();guard(u,g);if(r.error||r.data?.id!==id)throw Error("No se pudo actualizar el CV.");}
 async function preview(id){const u=owner(),g=epoch,key=u+"/"+id;const row=await get(id);guard(u,g);if(row.library_archived||row.library_expires_at!=null||row.scan_sha!==row.sha)throw Error("Imagen archivada, temporal o no verificada.");if(row.scan_status!=="clean")throw Error("Imagen en cuarentena: todavía no fue aprobada por el antivirus.");if(!IMAGE_TYPES.includes(row.mime))throw Error("No es una imagen.");if(urls.has(key))return urls.get(key);const object=await sb.storage.from(FILE_BUCKET).download(key);guard(u,g);if(object.error||!object.data||object.data.size!==row.size)throw Error("Imagen no disponible.");const bytes=new Uint8Array(await object.data.arrayBuffer());await verifyFileBytes(bytes,descriptor(row,"i"));guard(u,g);if(urls.has(key))return urls.get(key);if(urls.size>=24||previewBytes+bytes.byteLength>24*1024*1024)throw Error("Límite de vistas previas de esta sesión. Volvé a ingresar.");const url=URL.createObjectURL(new Blob([bytes],{type:row.mime}));urls.set(key,url);previewBytes+=bytes.byteLength;return url;}
 async function download(id,{cvOnly=false}={}){const u=owner(),g=epoch,row=await get(id);guard(u,g);if(cvOnly&&!["general","personalizado"].includes(row.library_kind))throw Error("Documento fuera de la biblioteca.");if(row.library_expires_at!=null&&Date.parse(row.library_expires_at)<=Date.now())throw Error("El documento temporal venció.");if(row.scan_status!=="clean"||row.scan_sha!==row.sha)throw Error("Archivo no aprobado por el antivirus.");const object=await sb.storage.from(FILE_BUCKET).download(u+"/"+id);guard(u,g);if(object.error||!object.data||object.data.size!==row.size)throw Error("Archivo no disponible.");const bytes=new Uint8Array(await object.data.arrayBuffer());await verifyFileBytes(bytes,descriptor(row,"a"));guard(u,g);return {name:row.name,blob:new Blob([bytes],{type:cvOnly?"application/pdf":"application/octet-stream"})};}
 function shareResult(data,slug,expectedAccess){
  const access=data?.access??"private",url=new URL(data?.link);
  if(data.status!=="ready"||!["private","public","protected"].includes(access)||(expectedAccess&&access!==expectedAccess)||url.origin!=="https://compartir.christianarleo.com"||url.search||url.username||url.password)throw Error("Enlace de Share inválido.");
  if(access==="private"?(url.pathname!=="/descargar/"+slug||!/^#t=[a-f0-9]{64}$/.test(url.hash)||data.code!==undefined):(url.pathname!=="/"+slug||Boolean(url.hash)||(access==="protected"?!/^[a-f0-9]{32}$/.test(data.code||""):data.code!==undefined)))throw Error("Enlace de Share inválido.");
  return access==="private"?url.href:{url:url.href,access,...(access==="protected"?{code:data.code}:{})};
 }
 async function sharePDF(id,{slug,days=7,access}={}){
  const u=owner(),g=epoch,row=await get(id);guard(u,g);
  if(row.library_archived||row.scan_status!=="clean"||row.scan_sha!==row.sha||(row.library_expires_at!=null&&Date.parse(row.library_expires_at)<=Date.now())||!["general","personalizado","otro"].includes(row.library_kind)||row.mime!=="application/pdf"||typeof slug!=="string"||slug.length>64||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)||![0,1,3,7,15,30].includes(days)||(access!==undefined&&!["private","public","protected"].includes(access)))throw Error("Documento o vigencia inválidos.");
  const r=await sb.functions.invoke("portfolio-cv-portal",{body:{action:"share_issue",file_id:id,slug,days,...(access?{access}:{})}});guard(u,g);
  if(r.error){
   const status=r.error.context?.status;
   if(status===429)throw Error("CGA Share alcanzó su cuota de enlaces activos o emisiones en las últimas 24 horas. Consultá el contador de Biblioteca. Revocar no reinicia el límite diario.");
   if(status===409)throw Error("Ese nombre de enlace está ocupado. Elegí otro nombre o administrá el enlace existente.");
   if(status===403)throw Error("El documento o la sesión no están autorizados para compartir. Actualizá la biblioteca.");
   if(status===400)throw Error("Nombre de enlace o vigencia inválidos.");
   throw Error("CGA Share no pudo confirmar la emisión. Consultá los enlaces existentes antes de volver a intentar.");
  }
  if(r.data?.status!=="ready")throw Error("CGA Share no confirmó la emisión. Consultá los enlaces existentes antes de repetirla.");
  return shareResult(r.data,slug,access??"private");
 }
 async function shareManage(action,args={}){
  const u=owner(),g=epoch;
  const r=await sb.functions.invoke("portfolio-cv-portal",{body:{action,...args}});guard(u,g);
  if(r.error?.context?.status===409)throw Error("Nombre ocupado, sin cambios o modalidad incompatible con el historial de descargas. Elegí otra URL o modalidad.");
  if(r.error||!r.data)throw Error("No se pudo administrar CGA Share. Actualizá o usá la administración histórica.");
  return r.data;
 }
 async function listShares(){
  const data=await shareManage("share_list");
  if(data.status!=="ok"||!Array.isArray(data.items)||data.items.length>20)throw Error("Listado de enlaces no disponible.");
  return {items:data.items,quota:data.quota};
 }
 async function rotateShare(id,slug,access){
  if(!/^[a-f0-9]{32}$/.test(id||"")||typeof slug!=="string"||slug.length>64||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))throw Error("Enlace inválido.");
  if(access!==undefined&&!["private","public","protected"].includes(access))throw Error("Modalidad inválida.");
  const data=await shareManage("share_rotate",{id,slug,...(access?{access}:{})});
  return shareResult(data,slug,access);
 }
 async function revokeShare(id){
  if(!/^[a-f0-9]{32}$/.test(id||""))throw Error("Enlace inválido.");
  const data=await shareManage("share_revoke",{id});
  if(data.status!=="revoked")throw Error("No se confirmó la revocación.");
 }
 function clear(){epoch++;for(const url of urls.values())URL.revokeObjectURL(url);urls.clear();previewBytes=0;}
 return {get,list,listCV,listDocuments,listShareable,listAttachments,selectAttachment,listFilePreferences,setFavorite,setTags,markRecent,previewPDF,sharePDF,listShares,rotateShare,revokeShare,upload,uploadCV,uploadDocument,editCV,preview,download,descriptor,clear};
}
