// Temporary Gmail handoff. Called only after signed Resend webhook verification.
// Gmail delivery is not malware clearance. Never release CGA quarantine.
export function eligible(event,row) {
 const d=event?.data;
 return event?.type==="email.received" && typeof d?.email_id==="string" && /^[a-f0-9-]{36}$/.test(d.email_id) && Array.isArray(d.received_for) && d.received_for.length===1 && d.received_for[0]==="hola@christianarleo.com" && Number.isInteger(row?.attachment_count) && row.attachment_count>0 && !/^CGA-ADJUNTOS-/i.test(d.subject||"") && !/(?:^|<)hola@christianarleo\.com>?$/i.test(d.from||"");
}
export async function forwardGmail({event,row,enabled,io}) {
 if(enabled!==true||!eligible(event,row))return "excluded";
 const id=event.data.email_id, ref=row.id;
 if(!/^[a-f0-9-]{36}$/.test(ref))throw Error("invalid_reference");
 if(await io.existing(ref))return "already_claimed";
 if(row.attachment_count>4)return "blocked_limits";
 const received=await io.received(id);
 if(received?.id!==id||!Array.isArray(received.received_for)||received.received_for.length!==1||received.received_for[0]!=="hola@christianarleo.com")return "blocked_route";
 const list=await io.list(id);
 if(list?.object!=="list"||list.has_more!==false||!Array.isArray(list.data)||list.data.length!==row.attachment_count)return "blocked_metadata";
 const declared=received.attachments;
 if(!Array.isArray(declared)||declared.length!==list.data.length)return "blocked_metadata";
 const allowed=new Set(["application/pdf","text/plain","image/png","image/jpeg","image/webp","image/gif","application/vnd.openxmlformats-officedocument.wordprocessingml.document","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","application/vnd.openxmlformats-officedocument.presentationml.presentation"]);
 let total=0;const ids=new Set();
 for(const a of list.data){
  if(!a||typeof a.id!=="string"||!/^[a-f0-9-]{36}$/.test(a.id)||ids.has(a.id)||!declared.some(x=>x.id===a.id&&x.filename===a.filename)||!allowed.has(a.content_type)||!Number.isSafeInteger(a.size)||a.size<1||a.size>5*1024*1024)return "blocked_metadata";
  ids.add(a.id);total+=a.size;
  if(total>5*1024*1024)return "blocked_limits";
  if(!io.validName(a.filename,a.content_type))return "blocked_metadata";
 }
 const files=[];
 for(const a of list.data){
  const bytes=await io.download(a);
  if(!(bytes instanceof Uint8Array)||bytes.length!==a.size||!io.validBytes(bytes,a.content_type))return "blocked_content";
  files.push({filename:a.filename,content:io.base64(bytes),content_type:a.content_type});
 }
 const claim=await io.claim(ref,id);
 if(claim!=="claimed")return claim;
 let outcome="send_uncertain";
 try{if(await io.send({subject:"CGA-ADJUNTOS-"+ref,attachments:files,idempotencyKey:"cga-gmail/"+id})===true)outcome="accepted";}catch{}
 await io.finish(ref,outcome);
 return outcome;
}
