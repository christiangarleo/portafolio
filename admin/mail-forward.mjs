import {sentText,parseFiles,FILES_PREFIX,FILE_UUID,FILE_COUNT,FILE_TOTAL} from "./mail-format.js?v=4";
// New editable message, never a retry/reply. Do not copy original recipient groups.
export async function prepareForwardDraft(message,{sender,loadInboundFiles,selectAttachment}){
 if(!message||message.deleted_at||!["inbound","outbound"].includes(message.direction)||message.direction==="outbound"&&message.status!=="accepted")throw Error("El mensaje no se puede reenviar.");
 if(message.body_limited)throw Error("El mensaje original está incompleto. No se reenviará una copia parcial.");
 if(typeof message.body!=="string")throw Error("Contenido original no disponible.");
 const ids=[];let descriptors=[],inline=false;
 if(message.direction==="inbound"){
  if(message.attachment_count){const rows=await loadInboundFiles(message.message_id);if(rows.length!==message.attachment_count||rows.length>FILE_COUNT)throw Error("No están disponibles todos los adjuntos del original.");ids.push(...rows.map(x=>x.file_id));}
 }else if(message.body.startsWith(FILES_PREFIX)){
  const envelope=parseFiles(message.body);descriptors=envelope.a;ids.push(...descriptors.map(x=>x.id));inline=descriptors.some(x=>x.d==="i");
 }
 if(ids.length>FILE_COUNT||new Set(ids).size!==ids.length||ids.some(x=>typeof x!=="string"||!FILE_UUID.test(x)))throw Error("Adjuntos del original inválidos.");
 let size=0;const hashes=new Set();
 for(const id of ids){
  const m=await selectAttachment(id),f=descriptors.find(x=>x.id===id);
  if(!m||m.id!==id||m.scan_status!=="clean"||m.scan_sha!==m.sha||m.library_archived||m.library_expires_at!=null||hashes.has(m.sha)||f&&(m.sha!==f.sha||m.name!==f.name||m.size!==f.size||m.mime!==f.mime))throw Error("Un adjunto del original no está disponible o no está verificado.");
  size+=m.size;hashes.add(m.sha);
 }
 if(size>FILE_TOTAL)throw Error("Los adjuntos superan el límite de envío.");
 const original=message.direction==="outbound"?sentText(message.body):message.body;
 if(original==="[Formato de correo no disponible]")throw Error("Formato del original no disponible.");
 const subject=String(message.subject||"Sin asunto").replace(/[\r\n\x00]/g," ");
 const forwarded=/^(fwd|rv):/i.test(subject)?subject:"Fwd: "+subject;
 const source="\n\n---------- Mensaje reenviado ----------\nDe: "+String(message.sender||"").replace(/[\r\n]/g," ")+"\nFecha: "+new Date(message.created_at).toISOString()+"\nAsunto: "+subject+"\n\n"+original;
 if(forwarded.length>180||source.length>5000)throw Error("El original supera el límite del compositor. No se recortará automáticamente.");
 return {draft:{v:1,sender,to:"",subject:forwarded,source,rich:false,signature:"",reply:null,attempt:null,categories:["general"],attachments:ids},inline};
}
