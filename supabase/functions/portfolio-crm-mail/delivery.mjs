import {formatProfileFrom} from "./sender-identity.mjs";
import {fileUsageAllowed,decodeOutgoing,FILE_BUCKET,prepareFileAttachments} from "./mail-format.js";
import {normalizeMailCategories} from "./mail-categories.mjs";
import {decodeRecipientIntent,makeQueuedRecipientPayload,providerRecipients} from "./mail-recipients.mjs";
const senders=new Set(["hola@christianarleo.com","correo@christianarleo.com"]);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Shared delivery: existing reserve RPC and provider idempotency remain authoritative.
export async function deliverMail({db,user,input,key,filesEnabled,reply,enqueue=null,fetcher=fetch,multiRecipientEnabled=false,loadSenderName=null}){
 const id=input?.id,lead=input?.lead_id,subject=typeof input?.subject==="string"?input.subject.trim():"",body=typeof input?.body==="string"?input.body.trim():"";
 let intent;try{intent=decodeRecipientIntent(input);}catch(e){return reply(200,{status:e.message==="invalid"?"invalid":"invalid_recipients"});}
 const {context,primary:recipient,extra,multi}=intent;
 if(multi&&!multiRecipientEnabled)return reply(200,{status:"multi_recipient_disabled"});
 const general=context==="general",replyId=input?.in_reply_to??null;
 const sender=input?.sender;
 if(typeof sender!=="string"||!senders.has(sender))return reply(200,{status:"invalid_sender"});
 if(replyId!==null&&(typeof replyId!=="string"||!uuid.test(replyId)))return reply(400,{status:"invalid_reply"});
 if(typeof id!=="string"||!uuid.test(id)||!subject||subject.length>180||/[\r\n\x00]/.test(subject)||!body||body.length>5000||!["rejection","followup","general"].includes(context))return reply(400,{status:"invalid"});
 if(general){if(!recipient||recipient.length>254||! /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(recipient)||(replyId!==null&&(typeof replyId!=="string"||!uuid.test(replyId))))return reply(400,{status:"invalid"});}
 else if(typeof lead!=="string"||!uuid.test(lead))return reply(400,{status:"invalid"});
 let categories;try{categories=normalizeMailCategories(input?.categories===undefined?["general"]:input.categories);}catch{return reply(200,{status:"invalid_category"});}
 let content;try{content=decodeOutgoing(body,input?.format);}catch{return reply(400,{status:"invalid"});}
 let attachments=[];
 if(input?.format==="cga-files-v1"){
  if(!general||!filesEnabled)return reply(200,{status:"files_not_configured"});
  try{attachments=await prepareFileAttachments(body,user.id,{
   metadata:async(actor,id)=>{const r=await db.from("portfolio_crm_files").select("id,name,mime,size,sha,scan_status,scan_sha,usage_eligible,library_kind,library_archived,library_expires_at").eq("user_id",actor).eq("id",id).maybeSingle();if(r.error||r.data?.library_archived===true||r.data?.library_expires_at!=null||!fileUsageAllowed(r.data))throw Error("invalid_file");return r.data;},
   download:async(path,size)=>{const r=await db.storage.from(FILE_BUCKET).download(path);if(r.error||!r.data||r.data.size!==size)throw Error("invalid_file");return new Uint8Array(await r.data.arrayBuffer());}
  });}catch{return reply(200,{status:"invalid_files"});}
 }
 if(enqueue){if(!general)return reply(400,{status:"invalid"});return enqueue({id,context:"general",...makeQueuedRecipientPayload(intent),sender,subject,body,categories,...(input.format?{format:input.format}:{}),in_reply_to:replyId});}
 let fromName="Christian Gabriel Arleo";
 if(loadSenderName){try{fromName=await loadSenderName(user.id,sender);}catch{return reply(503,{status:"storage_unavailable"});}}
 const reserve=multiRecipientEnabled?await db.rpc("cga_reserve_mail_recipients",{p_id:id,p_actor:user.id,p_recipient:recipient,p_lead:general?null:lead,p_subject:subject,p_body:body,p_context:context,p_reply:replyId,p_sender:sender,p_categories:categories,p_additional_to:extra.additional_to,p_cc:extra.cc,p_bcc:extra.bcc}):general?await db.rpc("reserve_portfolio_crm_general_mail",{p_id:id,p_actor:user.id,p_recipient:recipient,p_subject:subject,p_body:body,p_reply:replyId,p_sender:sender,p_categories:categories}):await db.rpc("reserve_portfolio_crm_mail",{p_id:id,p_lead:lead,p_actor:user.id,p_subject:subject,p_body:body,p_context:context,p_sender:sender,p_reply:replyId,p_categories:categories});
 if(reserve.error?.code==="P0001"){
  const known={cga_recipient_suppressed:"contact_blocked",cga_retired_mail_id:"conflict",cga_recipient_limit:"limit",cga_recipient_uncertain:"contact_blocked",cga_recipient_duplicate:"duplicate"};
  if(Object.hasOwn(known,reserve.error.message))return reply(200,{status:known[reserve.error.message]});
 }
 if(reserve.error||!reserve.data)return reply(503,{status:"storage_unavailable"});
 if(reserve.data.status!=="reserved")return reply(200,{status:reserve.data.status==="uncertain_previous"?"contact_blocked":reserve.data.status});
 // The reservation is authoritative; never substitute a different sender.
 const replyAddress=reserve.data.sender;
 if(replyAddress!==sender||!senders.has(replyAddress))return reply(503,{status:"uncertain"});
 let addresses;try{addresses=providerRecipients(reserve.data,intent);}catch{return reply(503,{status:"uncertain"});}
 let status="uncertain",providerId=null,providerHttp=null;
 try{
   const r=await fetcher("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json","Idempotency-Key":"portfolio-crm/"+id},body:JSON.stringify({from:formatProfileFrom(fromName,replyAddress),...addresses,reply_to:replyAddress,subject,text:content.text,...(content.html?{html:content.html}:{}),...(attachments.length?{attachments}:{})}),signal:AbortSignal.timeout(10000)});
   providerHttp=r.status;
   if(r.ok){const result=await r.json().catch(()=>null);if(typeof result?.id==="string"&&result.id){status="accepted";providerId=result.id;}}
   else if(r.status>=400&&r.status<500&&![408,409,429].includes(r.status))status="failed";
 }catch{/* ambiguous outcome: never retry automatically */}
 const acceptedAt=status==="accepted"?new Date().toISOString():null;
 const result=await db.from("portfolio_crm_mail").update({status,provider_id:providerId,accepted_at:acceptedAt}).eq("id",id).eq("status","pending").select("id").maybeSingle();
 if(result.error||!result.data)return reply(503,{status:"uncertain"});
 if(status==="accepted"&&!general){
   // Authoritative history is portfolio_crm_mail; legacy indicators are best-effort.
   if(context==="followup")await db.from("portfolio_cv_leads").update({email_sent_at:acceptedAt,status:"contactado"}).eq("id",lead).eq("decision_status","avanzar");
   await db.from("portfolio_cv_lead_activities").insert({lead_id:lead,event_type:context==="rejection"?"rechazo_correo_confirmado":"correo_confirmado_enviado",details:{channel:"email",source:"crm_resend",message_id:id}});
 }
 if(status!=="accepted"&&!general){
   const eventType="correo_crm_error_"+(providerHttp===null?"network":String(providerHttp));
   const audit=await db.from("portfolio_cv_lead_activities").insert({lead_id:lead,event_type:eventType,details:{channel:"email",source:"crm_resend",message_id:id,provider_http:providerHttp}});
   if(audit.error)console.warn("crm_mail_diagnostic_write_failed");
   console.warn("crm_mail_provider_result",status,providerHttp);
 }
 return reply(200,{status,provider_http:providerHttp,sender:replyAddress});
}
