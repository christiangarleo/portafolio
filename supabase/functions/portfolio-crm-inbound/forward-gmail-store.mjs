import { fileName,checkFileBytes,base64File } from "../portfolio-crm-mail/mail-format.js";
import { forwardGmail,eligible } from "./forward-gmail.mjs";
const TABLE="cga_mail_gmail_handoffs";
const env=k=>Deno.env.get(k)||"";
export async function handoffGmail({db,event,row,boundedBody}){
 if(env("CGA_MAIL_GMAIL_HANDOFF_ENABLED")!=="true"||!eligible(event,row))return "excluded";
 const dest=env("CGA_MAIL_GMAIL_DESTINATION").trim().toLowerCase(),readKey=env("RESEND_CRM_INBOUND_API_KEY"),sendKey=env("RESEND_CRM_API_KEY");
 const hosts=env("RESEND_CRM_ATTACHMENT_DOWNLOAD_HOSTS").split(",").map(x=>x.trim().toLowerCase()).filter(Boolean);
 if(!/^[a-z0-9][a-z0-9.+_-]*@gmail\.com$/.test(dest)||!readKey||!sendKey||!hosts.length)throw Error("handoff_not_configured");
 const links=await db.from("portfolio_crm_inbound_attachments").select("file_id").eq("inbound_id",row.id).limit(9);
 if(links.error)throw Error("handoff_scan_lookup");
 const fileIds=(links.data||[]).map(x=>x.file_id);
 if(fileIds.length){
  const scan=await db.from("portfolio_crm_files").select("scan_status").in("id",fileIds);
  if(scan.error||scan.data?.length!==fileIds.length)throw Error("handoff_scan_lookup");
  if(scan.data.some(x=>x.scan_status==="infected"))return "blocked_known_infected";
 }
 const get=async path=>{
  const r=await fetch("https://api.resend.com/emails/receiving/"+path,{headers:{Authorization:"Bearer "+readKey},redirect:"error",signal:AbortSignal.timeout(8000)});
  if(!r.ok)throw Error("handoff_provider_read");
  return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(await boundedBody(r.body,2097152)));
 };
 const existing=async ref=>{
  const r=await db.from(TABLE).select("status").eq("inbound_id",ref).maybeSingle();
  if(r.error)throw Error("handoff_claim_lookup");
  return !!r.data;
 };
 return forwardGmail({event,row,enabled:true,io:{
  existing,received:get,list:id=>get(id+"/attachments?limit=100"),
  validName:(name,mime)=>{try{return fileName(name).mime===mime;}catch{return false;}},
  validBytes:(bytes,mime)=>{try{return checkFileBytes(bytes,mime);}catch{return false;}},
  base64:base64File,
  download:async a=>{
   const u=new URL(a.download_url);
   if(u.protocol!=="https:"||u.username||u.password||u.port||!hosts.includes(u.hostname)||!Number.isFinite(Date.parse(a.expires_at))||Date.parse(a.expires_at)<=Date.now())throw Error("handoff_download_origin");
   const r=await fetch(u.href,{redirect:"error",signal:AbortSignal.timeout(8000)});
   if(!r.ok)throw Error("handoff_download");
   return boundedBody(r.body,a.size);
  },
  claim:async(ref,id)=>{
   const day=new Date().toISOString().slice(0,10);
   for(let slot=1;slot<=5;slot++){
    const r=await db.from(TABLE).insert({inbound_id:ref,provider_email_id:id,day,slot});
    if(!r.error)return "claimed";
    if(r.error.code!=="23505")throw Error("handoff_claim");
    if(await existing(ref))return "already_claimed";
   }
   return "quota_deferred";
  },
  send:async p=>{
   const r=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+sendKey,"Content-Type":"application/json","Idempotency-Key":p.idempotencyKey},body:JSON.stringify({from:"hola@christianarleo.com",to:[dest],subject:p.subject,text:"Adjuntos de un correo recibido en CGA Mail. Gmail aporta filtros de seguridad, no certifica ausencia de malware. Abrir únicamente si se esperaba el documento. No responder a este mensaje.",attachments:p.attachments}),redirect:"error",signal:AbortSignal.timeout(10000)});
   if(!r.ok)return false;
   const value=JSON.parse(new TextDecoder().decode(await boundedBody(r.body,65536)));
   return typeof value.id==="string"&&/^[a-f0-9-]{36}$/.test(value.id);
  },
  finish:async(ref,status)=>{
   const r=await db.from(TABLE).update({status}).eq("inbound_id",ref).eq("status","claimed").select("inbound_id").maybeSingle();
   if(r.error||!r.data)throw Error("handoff_outcome_unknown");
  }
 }});
}
