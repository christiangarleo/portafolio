import {FILE_MAX,FILE_TOTAL,FILE_COUNT,FILE_UUID,fileName,fileDigest,checkFileBytes} from "../portfolio-crm-mail/mail-format.js";

// No signed URL, provider body, filename or file content is logged.
// Adapters isolate provider and private storage; this module never marks a file clean.
async function stableId(messageId,attachmentId){
 const hash=await fileDigest(new TextEncoder().encode("cga-inbound-v1:"+JSON.stringify([messageId,attachmentId])));
 const x=hash.slice(0,12)+"4"+hash.slice(13,16)+"8"+hash.slice(17,32);
 return [x.slice(0,8),x.slice(8,12),x.slice(12,16),x.slice(16,20),x.slice(20)].join("-");
}
export async function importInboundAttachments({messageId,ownerId,expectedCount,list,download,findLink,persist}){
 if(!FILE_UUID.test(messageId)||!FILE_UUID.test(ownerId)||!Number.isSafeInteger(expectedCount)||expectedCount<0)throw Error("invalid_import_scope");
 if(expectedCount===0||expectedCount>100)return {imported:0,existing:0,rejected:expectedCount};
 const items=await list();
 if(!Array.isArray(items)||items.length!==expectedCount||items.some(x=>typeof x?.id!=="string"||!x.id.length||x.id.length>200)||new Set(items.map(x=>x.id)).size!==items.length)throw Error("invalid_attachment_list");
 let total=0,imported=0,existing=0,rejected=Math.max(0,items.length-FILE_COUNT);
 for(const a of items.slice(0,FILE_COUNT)){
  // Provider fields are validated, never used as a storage path.
  if(!Number.isSafeInteger(a.size)||typeof a.filename!=="string"||typeof a.content_type!=="string")throw Error("invalid_attachment_metadata");
  let file;try{file=fileName(a.filename);}catch{rejected++;continue;}
  if(a.size<1||a.size>FILE_MAX||total+a.size>FILE_TOTAL||![file.mime,"application/octet-stream"].includes(a.content_type.toLowerCase())){rejected++;continue;}
  total+=a.size;
  const id=await stableId(messageId,a.id);
  const linked=await findLink(messageId,a.id);
  if(linked){if(linked!==id)throw Error("attachment_link_conflict");existing++;continue;}
  const bytes=await download(a,FILE_MAX);
  if(!(bytes instanceof Uint8Array)||bytes.length!==a.size)throw Error("attachment_size_mismatch");
  try{checkFileBytes(bytes,file.mime);}catch{rejected++;continue;}
  const row={id,user_id:ownerId,name:file.name,mime:file.mime,size:bytes.length,sha:await fileDigest(bytes),reusable:false};
  await persist({messageId,attachmentId:a.id,row,bytes});
  imported++;
 }
 return {imported,existing,rejected};
}
