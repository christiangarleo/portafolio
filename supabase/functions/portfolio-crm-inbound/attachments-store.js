import {FILE_BUCKET,FILE_MAX,FILE_UUID,verifyFileBytes} from "../portfolio-crm-mail/mail-format.js";
import {importInboundAttachments} from "./attachments.js";

// Resend List Attachments contract confirmed in documentation supplied 2026-11-29.
// The authenticated provider URL is never sent to the UI.
export async function importFromResend({db,emailId,messageId,expectedCount,apiKey,ownerId,downloadHosts,boundedBody}){
 if(!FILE_UUID.test(emailId)||!FILE_UUID.test(ownerId)||!apiKey||!downloadHosts.length)throw Error("import_not_configured");
 const admin=await db.from("portfolio_cv_admins").select("user_id").eq("user_id",ownerId).maybeSingle();
 if(admin.error||!admin.data)throw Error("import_owner_not_approved");
 const links="portfolio_crm_inbound_attachments",files="portfolio_crm_files",bucket=db.storage.from(FILE_BUCKET);
 const getFile=async id=>{
  const r=await db.from(files).select("id,user_id,name,mime,size,sha,reusable").eq("id",id).maybeSingle();
  if(r.error)throw Error("file_metadata_unavailable");return r.data;
 };
 const findLink=async (mid,aid)=>{
  const r=await db.from(links).select("file_id").eq("inbound_id",mid).eq("provider_attachment_id",aid).maybeSingle();
  if(r.error)throw Error("attachment_link_unavailable");
  if(!r.data)return null;
  const row=await getFile(r.data.file_id);
  if(!row||row.user_id!==ownerId)throw Error("attachment_owner_conflict");
  return r.data.file_id;
 };
 return importInboundAttachments({
  messageId,ownerId,expectedCount,findLink,
  list:async()=>{
   const response=await fetch("https://api.resend.com/emails/receiving/"+emailId+"/attachments?limit=100",{headers:{Authorization:"Bearer "+apiKey},redirect:"error",signal:AbortSignal.timeout(10000)});
   if(!response.ok)throw Error("attachment_list_unavailable");
   const result=JSON.parse(new TextDecoder().decode(await boundedBody(response.body,262144)));
   if(result.object!=="list"||!Array.isArray(result.data)||result.has_more!==false)throw Error("invalid_or_incomplete_attachment_list");
   return result.data;
  },
  download:async(a,max)=>{
   const url=new URL(a.download_url);
   if(url.protocol!=="https:"||url.username||url.password||url.port||!downloadHosts.includes(url.hostname))throw Error("invalid_download_origin");
   if(typeof a.expires_at!=="string"||!Number.isFinite(Date.parse(a.expires_at))||Date.parse(a.expires_at)<=Date.now())throw Error("expired_attachment_url");
   const response=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(10000)});
   if(!response.ok)throw Error("attachment_download_unavailable");
   const limit=Math.min(max,a.size);return boundedBody(response.body,limit);
  },
  persist:async({messageId,attachmentId,row,bytes})=>{
   const existing=await getFile(row.id);
   if(!existing){
    const inserted=await db.from(files).insert(row);
    if(inserted.error&&inserted.error.code!=="23505")throw Error("file_metadata_insert_failed");
   }
   const current=await getFile(row.id);
   if(!current||Object.keys(row).some(k=>current[k]!==row[k]))throw Error("file_metadata_conflict");
   const path=row.user_id+"/"+row.id;
   const uploaded=await bucket.upload(path,new Blob([bytes],{type:row.mime}),{contentType:row.mime,upsert:false,cacheControl:"0"});
   if(uploaded.error){
    // A retry may encounter the immutable object left by an earlier attempt.
    const prior=await bucket.download(path);
    if(prior.error||!prior.data||prior.data.size!==row.size||prior.data.size>FILE_MAX)throw Error("file_upload_failed");
    await verifyFileBytes(new Uint8Array(await prior.data.arrayBuffer()),{id:row.id,name:row.name,mime:row.mime,size:row.size,sha:row.sha,d:"a"});
   }
   const linked=await db.from(links).insert({inbound_id:messageId,provider_attachment_id:attachmentId,file_id:row.id});
   if(linked.error&&linked.error.code!=="23505")throw Error("attachment_link_failed");
   if(await findLink(messageId,attachmentId)!==row.id)throw Error("attachment_link_conflict");
  }
 });
}
