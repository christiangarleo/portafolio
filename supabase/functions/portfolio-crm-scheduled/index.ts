import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.57.0";
import {deliverMail} from "../portfolio-crm-mail/delivery.mjs";
import {classifyDispatchResult} from "./dispatch-result.mjs";
import {recoverScheduledDraft} from "./recover-draft.mjs";
const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
const origins=new Set(["https://christianarleo.com","https://www.christianarleo.com"]);
const table="portfolio_crm_scheduled_mail",uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const validTime=(v:unknown)=>typeof v==="string"&&Number.isFinite(Date.parse(v))&&Date.parse(v)>=Date.now()+60000&&Date.parse(v)<=Date.now()+30*86400000;
async function approved(user:{id:string,email?:string}){
 if(!user.email)return false;
 const r=await db.from("portfolio_cv_admins").select("approved_email").eq("user_id",user.id).maybeSingle();
 return !r.error&&r.data?.approved_email?.toLowerCase()===user.email.toLowerCase();
}
async function enabled(){const r=await db.from("portfolio_crm_schedule_control").select("enabled").eq("id",true).maybeSingle();return !r.error&&r.data?.enabled===true;}
Deno.serve(async req=>{
 const origin=req.headers.get("origin")||"";
 const headers={"Access-Control-Allow-Origin":origins.has(origin)?origin:"https://christianarleo.com","Access-Control-Allow-Headers":"authorization, apikey, x-client-info, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store","Content-Type":"application/json","Vary":"Origin"};
 const reply=(status:number,data:object)=>new Response(JSON.stringify(data),{status,headers});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST"||(origin&&!origins.has(origin)))return reply(403,{status:"forbidden"});
 const key=Deno.env.get("RESEND_CRM_API_KEY"),filesEnabled=Deno.env.get("PORTFOLIO_CRM_FILES_ENABLED")==="true";
 const ready=Boolean(key)&&Deno.env.get("PORTFOLIO_CRM_MAIL_ENABLED")==="true";
 const multiRecipientEnabled=Deno.env.get("PORTFOLIO_CRM_MULTI_RECIPIENT_ENABLED")==="true";
 const nonce=req.headers.get("X-CGA-Schedule-Nonce");
 if(nonce!==null){
  if(origin||!/^[a-f0-9]{64}$/.test(nonce))return reply(403,{status:"forbidden"});
  if(!ready)return reply(503,{status:"sender_not_configured"});
  const claim=await db.rpc("cga_claim_scheduled_mail",{p_nonce:nonce});
  if(claim.error)return reply(503,{status:"storage_unavailable"});
  const job=claim.data;if(!job)return reply(403,{status:"denied_or_empty"});
  let status="uncertain",detail="unconfirmed";
  try{
   const {data:{user},error}=await db.auth.admin.getUserById(job.actor_id);
   if(error||!user){detail="identity_unavailable";}
   else if(!await approved(user)){status="failed";detail="forbidden";}
   else{
    const response=await deliverMail({db,user,input:job.payload,key:key!,filesEnabled,reply,multiRecipientEnabled});
    const result=await response.json(),code=result.status;
    const outcome=classifyDispatchResult(code);status=outcome.status;detail=outcome.detail;
   }
  }catch{/* ambiguous outcome: no retry */}
  const done=await db.from(table).update({status,detail,finished_at:new Date().toISOString()}).eq("id",job.id).eq("status","dispatching").select("id").maybeSingle();
  return done.error||!done.data?reply(503,{status:"uncertain"}):reply(200,{status});
 }
 const token=req.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
 if(!token)return reply(401,{status:"unauthorized"});
 const {data:{user},error}=await db.auth.getUser(token);
 if(error||!user)return reply(401,{status:"unauthorized"});
 if(!await approved(user))return reply(403,{status:"forbidden"});
 let input;try{const raw=await req.text();if(raw.length>24000)return reply(413,{status:"invalid"});input=JSON.parse(raw);}catch{return reply(400,{status:"invalid"});}
 const action=input?.action;
 if(action==="capabilities")return reply(200,{status:"ok",enabled:ready&&await enabled(),multi_recipient:ready&&multiRecipientEnabled,schedule_actions:true});
 if(action==="list"||action==="lookup"){
  if(action==="lookup"&&!uuid.test(input.id||""))return reply(400,{status:"invalid"});
  let query=db.from(table).select("id,status,scheduled_at,detail,payload").eq("actor_id",user.id);
  if(action==="lookup")query=query.eq("id",input.id);
  const r=await query.order("scheduled_at",{ascending:false}).limit(action==="lookup"?1:100);
  if(r.error)return reply(503,{status:"storage_unavailable"});
  return reply(200,{status:"ok",items:(r.data||[]).map(x=>({id:x.id,status:x.status,scheduled_at:x.scheduled_at,detail:x.detail,subject:x.payload.subject,sender:x.payload.sender,recipient:x.payload.recipient_contract==="multi-v1"?x.payload.primary_recipient:x.payload.recipient,...(x.payload.recipient_contract==="multi-v1"?{recipient_groups:{additional_to:x.payload.additional_to,cc:x.payload.cc,bcc:x.payload.bcc}}:{}),categories:Array.isArray(x.payload.categories)?x.payload.categories:["general"]}))});
 }
 if(!uuid.test(input?.id||""))return reply(400,{status:"invalid"});
 if(action==="send_now"||action==="recover_draft"){
  if(typeof input.expected_at!=="string"||!Number.isFinite(Date.parse(input.expected_at)))return reply(400,{status:"invalid_date"});
  if(action==="send_now"){
   if(!ready||!await enabled())return reply(200,{status:"schedule_disabled"});
   const pending=await db.from(table).select("payload,status").eq("id",input.id).eq("actor_id",user.id).maybeSingle();
   if(pending.error)return reply(503,{status:"storage_unavailable"});
   if(!pending.data||pending.data.status!=="scheduled")return reply(200,{status:"not_pending"});
   if(pending.data.payload.recipient_contract==="multi-v1"&&!multiRecipientEnabled)return reply(200,{status:"multi_recipient_disabled"});
   const r=await db.rpc("cga_schedule_make_due",{p_id:input.id,p_actor:user.id,p_expected_at:input.expected_at});
   return r.error?reply(503,{status:"storage_unavailable"}):reply(200,r.data);
  }
  const job=await db.from(table).select("payload,status,scheduled_at").eq("id",input.id).eq("actor_id",user.id).maybeSingle();
  if(job.error)return reply(503,{status:"storage_unavailable"});
  if(!job.data||job.data.status!=="scheduled")return reply(200,{status:"not_pending"});
  let recovered;
  try{recovered=recoverScheduledDraft(job.data.payload);}catch{return reply(200,{status:"unsupported_draft"});}
  for(const f of recovered.manifest){
   const r=await db.from("portfolio_crm_files").select("id,name,mime,size,sha,scan_status,scan_sha,library_archived,library_expires_at").eq("user_id",user.id).eq("id",f.id).maybeSingle();
   const m=r.data;if(r.error||!m||m.name!==f.name||m.mime!==f.mime||m.size!==f.size||m.sha!==f.sha||m.scan_sha!==f.sha||m.scan_status!=="clean"||m.library_archived||m.library_expires_at!=null)return reply(200,{status:"invalid_files"});
  }
  const r=await db.rpc("cga_schedule_recover_draft",{p_id:input.id,p_actor:user.id,p_expected_at:input.expected_at,p_payload:job.data.payload,p_draft:recovered.draft,p_revision:crypto.randomUUID()});
  return r.error?reply(503,{status:"storage_unavailable"}):reply(200,r.data);
 }
 if(action==="cancel"||action==="reschedule"){
  if(action==="reschedule"&&(!await enabled()||!validTime(input.scheduled_at)))return reply(200,{status:"invalid_date"});
  const patch=action==="cancel"?{status:"cancelled",finished_at:new Date().toISOString(),detail:"cancelled"}:{scheduled_at:input.scheduled_at};
  // Legacy clients can still use their old contract; new clients always supply
  // the displayed timestamp, so a stale cancel/reschedule cannot win a race.
  if(input.expected_at!==undefined&&(typeof input.expected_at!=="string"||!Number.isFinite(Date.parse(input.expected_at))))return reply(400,{status:"invalid_date"});
  let query=db.from(table).update(patch).eq("id",input.id).eq("actor_id",user.id).eq("status","scheduled");
  if(input.expected_at!==undefined)query=query.eq("scheduled_at",input.expected_at);
  const r=await query.select("id,status").maybeSingle();
  return r.error?reply(503,{status:"storage_unavailable"}):reply(200,{status:r.data?.status??"not_pending"});
 }
 if(action!=="schedule")return reply(400,{status:"invalid"});
 if(!ready||!await enabled())return reply(200,{status:"schedule_disabled"});
 if(typeof input.scheduled_at!=="string"||!Number.isFinite(Date.parse(input.scheduled_at)))return reply(200,{status:"invalid_date"});
 return deliverMail({db,user,input,key:key!,filesEnabled,reply,multiRecipientEnabled,enqueue:async payload=>{
  const r=await db.rpc("cga_enqueue_scheduled_mail",{p_id:payload.id,p_actor:user.id,p_payload:payload,p_when:input.scheduled_at});
  if(r.error?.code==="P0001"&&r.error.message==="cga_invalid_reply")return reply(200,{status:"invalid_reply"});
  if(r.error?.code==="P0001"&&r.error.message==="cga_retired_mail_id")return reply(200,{status:"conflict"});
  return r.error?reply(503,{status:"storage_unavailable"}):reply(200,r.data);
 }});
});
