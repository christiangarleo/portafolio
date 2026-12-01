// QA-only derivative of forward-gmail-store.mjs blob 3b905246f32c1d3ca78efd67bd613dc215e39ef7. Never used by production.
import { fileName,checkFileBytes,base64File,fileDigest } from "../portfolio-crm-mail/mail-format.js";
import { forwardGmail,eligible } from "../portfolio-crm-inbound/forward-gmail.mjs";
const TABLE="cga_mail_handoff_053_qa";
const env=k=>Deno.env.get(k)||"";
export async function handoffGmail({db,event,row,boundedBody}){
 if(env("CGA_MAIL_HANDOFF_QA_TEST_TOKEN").length<32||!eligible(event,row))return "excluded";
 const dest=env("CGA_MAIL_FORWARD_QA_DESTINATION").trim().toLowerCase(),readKey=env("RESEND_CRM_INBOUND_API_KEY"),sendKey=env("RESEND_CRM_API_KEY");
 const hosts=env("RESEND_CRM_ATTACHMENT_DOWNLOAD_HOSTS").split(",").map(x=>x.trim().toLowerCase()).filter(Boolean);
 if(row.id!=="1f2eb2f1-d5db-43bf-8d21-27af0f8be080"||event.data.email_id!=="eac03e90-c93e-4d2f-be4f-1c92c7dd5e2d"||event.data.subject!=="CGA-MAIL-QA-045-BCC"||row.attachment_count!==1)throw Error("qa_fixture_scope");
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
   if(a.id!=="86a3a1b4-bedf-4a9f-ae39-06a9850dae89"||a.filename!=="CGA-MAIL-QA-045.txt"||a.size!==60||a.content_type!=="text/plain")throw Error("qa_fixture_metadata");
   const u=new URL(a.download_url);
   if(u.protocol!=="https:"||u.username||u.password||u.port||!hosts.includes(u.hostname)||!Number.isFinite(Date.parse(a.expires_at))||Date.parse(a.expires_at)<=Date.now())throw Error("handoff_download_origin");
   const r=await fetch(u.href,{redirect:"error",signal:AbortSignal.timeout(8000)});
   if(!r.ok)throw Error("handoff_download");
   const bytes=await boundedBody(r.body,a.size);
   if(bytes.length!==60||await fileDigest(bytes)!=="6b740c2d8fa50310f362d8135657d4bcbfd94f33dd8b667a973163963dad7247")throw Error("qa_fixture_digest");
   return bytes;
  },
  claim:async(ref,id)=>{
   const day=new Date().toISOString().slice(0,10);
   for(let slot=1;slot<=1;slot++){
    const r=await db.from(TABLE).insert({inbound_id:ref,provider_email_id:id,day,slot});
    if(!r.error)return "claimed";
    if(r.error.code!=="23505")throw Error("handoff_claim");
    if(await existing(ref))return "already_claimed";
   }
   return "quota_deferred";
  },
  send:async p=>{
   if(p.subject!=="CGA-ADJUNTOS-"+row.id||p.attachments.length!==1||p.attachments[0].filename!=="CGA-MAIL-QA-045.txt"||p.idempotencyKey!=="cga-gmail/"+event.data.email_id)throw Error("qa_payload_scope");
   const r=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+sendKey,"Content-Type":"application/json","Idempotency-Key":"cga-gmail-qa053/"+event.data.email_id},body:JSON.stringify({from:"hola@christianarleo.com",to:[dest],subject:"CGA-ADJUNTOS-QA-053",text:"Prueba sintética autorizada MAIL-05.3. Sin datos personales. No responder. Gmail no certifica ausencia de malware.",attachments:p.attachments}),redirect:"error",signal:AbortSignal.timeout(10000)});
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
