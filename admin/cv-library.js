import {FILE_BUCKET,FILE_MAX,FILE_UUID,fileName,fileDigest,checkFileBytes,validateFileDescriptor,verifyFileBytes} from "./mail-format.js?v=4";
const table="portfolio_crm_files",columns="id,name,mime,size,sha,scan_status,scan_sha,library_kind,library_title,library_archived,created_at";
const titleOf=value=>{const s=String(value||"").trim();if(!s||s.length>140||/[\x00-\x1f\x7f]/.test(s))throw Error("Ingresá un nombre de hasta 140 caracteres.");return s;};
export function createCVLibrary({sb,actor}){
 let epoch=0;
 function owner(){const u=actor();if(!FILE_UUID.test(u||""))throw Error("Sesión no autorizada.");return u;}
 function guard(u,g){if(actor()!==u||g!==epoch)throw Error("Sesión modificada.");}
 async function list(){const u=owner(),g=epoch;const r=await sb.from(table).select(columns).eq("user_id",u).not("library_kind","is",null).order("created_at",{ascending:false}).limit(200);guard(u,g);if(r.error)throw Error("No se pudo consultar la biblioteca.");return r.data||[];}
 async function find(u,g,sha){const r=await sb.from(table).select(columns).eq("user_id",u).eq("sha",sha).not("library_kind","is",null).maybeSingle();guard(u,g);if(r.error)throw Error("No se pudo comprobar si el CV ya existe.");return r.data;}
 async function upload(file,title,kind){
  const u=owner(),g=epoch;title=titleOf(title);
  if(!["general","personalizado"].includes(kind))throw Error("Tipo inválido.");
  if(!file||file.size<1||file.size>FILE_MAX)throw Error("Seleccioná un PDF de hasta 5 MiB.");
  const {name,mime}=fileName(file.name);if(mime!=="application/pdf")throw Error("Seleccioná un PDF.");
  const bytes=new Uint8Array(await file.arrayBuffer());checkFileBytes(bytes,mime);const sha=await fileDigest(bytes);guard(u,g);
  let row=await find(u,g,sha),existing=Boolean(row);
  if(!row){
   const id=crypto.randomUUID();const draft={id,user_id:u,name,mime,size:bytes.length,sha,reusable:false,library_kind:kind,library_title:title};
   validateFileDescriptor({id,name,mime,size:bytes.length,sha,d:"a"});
   const r=await sb.from(table).insert(draft);guard(u,g);
   if(r.error){
    if(r.error.code!=="23505")throw Error("No se pudo registrar el CV.");
    row=await find(u,g,sha);if(!row)throw Error("No se pudo recuperar el registro duplicado.");existing=true;
   }else row={...draft,scan_status:"pending",library_archived:false};
  }
  if(row.size!==bytes.length)throw Error("El documento no coincide con el registro existente.");
  // Only a pending object can be uploaded; retries use the same immutable path.
  if(row.scan_status==="pending"){
   const r=await sb.storage.from(FILE_BUCKET).upload(u+"/"+row.id,new Blob([bytes],{type:mime}),{upsert:false,contentType:mime,cacheControl:"0"});guard(u,g);
   if(r.error){
    const conflict=String(r.error.statusCode||r.error.status||"")==="409"||r.error.error==="Duplicate";
    if(!conflict)throw Error("No se confirmó la carga. Podés reintentar el mismo PDF sin duplicarlo.");
   }
  }
  return {id:row.id,existing,archived:row.library_archived,scan_status:row.scan_status};
 }
 async function edit(id,patch){const u=owner(),g=epoch;if(!FILE_UUID.test(id))throw Error("Documento inválido.");const change={};if(Object.hasOwn(patch,"title"))change.library_title=titleOf(patch.title);if(Object.hasOwn(patch,"archived")){if(typeof patch.archived!=="boolean")throw Error("Estado inválido.");change.library_archived=patch.archived;}const r=await sb.from(table).update(change).eq("user_id",u).eq("id",id).not("library_kind","is",null).select("id").single();guard(u,g);if(r.error||r.data?.id!==id)throw Error("No se pudo actualizar el CV.");}
 async function download(id){const u=owner(),g=epoch;if(!FILE_UUID.test(id))throw Error("Documento inválido.");const r=await sb.from(table).select(columns).eq("id",id).eq("user_id",u).not("library_kind","is",null).single();guard(u,g);const f=r.data;if(r.error||!f||f.scan_status!=="clean"||f.scan_sha!==f.sha)throw Error("El archivo todavía no está aprobado para descarga.");const o=await sb.storage.from(FILE_BUCKET).download(u+"/"+id);guard(u,g);if(o.error||!o.data||o.data.size!==f.size)throw Error("Archivo no disponible.");const bytes=new Uint8Array(await o.data.arrayBuffer());await verifyFileBytes(bytes,validateFileDescriptor({id:f.id,name:f.name,mime:f.mime,size:f.size,sha:f.sha,d:"a"}));guard(u,g);return {name:f.name,blob:new Blob([bytes],{type:"application/pdf"})};}
 return {list,upload,edit,download,clear(){epoch++;}};
}
