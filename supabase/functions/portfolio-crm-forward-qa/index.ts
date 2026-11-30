import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.57.0";
import {forwardPilot} from "./forward-pilot.mjs";
import {eligible} from "./forward-policy.mjs";
const env=(k:string)=>Deno.env.get(k)||"";
const service=env("SUPABASE_SERVICE_ROLE_KEY"),url=env("SUPABASE_URL");
const db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
const pilot="MAIL-04.7",table="cga_mail_forward_qa_claims",subject="CGA-MAIL-QA-045-BCC",name="CGA-MAIL-QA-045.txt";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reply=(status:number,data:object)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
const enc=new TextEncoder();
async function same(a:string,b:string){
 if(!a||!b||a.length>8192)return false;
 const [x,y]=await Promise.all([crypto.subtle.digest("SHA-256",enc.encode(a)),crypto.subtle.digest("SHA-256",enc.encode(b))]);
 let d=0;const u=new Uint8Array(x),v=new Uint8Array(y);for(let i=0;i<u.length;i++)d|=u[i]^v[i];return d===0;
}
async function readBounded(stream:ReadableStream<Uint8Array>|null,max:number){
 if(!stream)throw Error("missing_body");
 const reader=stream.getReader();const chunks:Uint8Array[]=[];let n=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>max){await reader.cancel();throw Error("size_limit");}chunks.push(value);}}
 finally{reader.releaseLock();}
 const bytes=new Uint8Array(n);let i=0;for(const c of chunks){bytes.set(c,i);i+=c.length;}return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
}
Deno.serve(async req=>{
 if(req.method!=="POST")return reply(405,{status:"method"});
 const qaToken=env("CGA_MAIL_FORWARD_QA_TEST_TOKEN");
 const serviceAuthorized=!!service&&await same(req.headers.get("Authorization")||"","Bearer "+service);
 const qaAuthorized=qaToken.length>=32&&qaToken.length<=256&&await same(req.headers.get("x-cga-qa-token")||"",qaToken);
 if(!serviceAuthorized&&!qaAuthorized)return reply(403,{status:"forbidden"});
 let action;try{action=(await readBounded(req.body,512)).action;}catch{return reply(400,{status:"invalid"});}
 if(!["status","inspect","run"].includes(action))return reply(400,{status:"invalid_action"});
 const config={enabled:env("CGA_MAIL_FORWARD_QA_ENABLED")==="true",approvedEmailId:env("CGA_MAIL_FORWARD_QA_EMAIL_ID"),destination:env("CGA_MAIL_FORWARD_QA_DESTINATION"),sender:"hola@christianarleo.com",readKey:env("RESEND_CRM_INBOUND_API_KEY"),sendKey:env("RESEND_CRM_API_KEY"),downloadHosts:env("RESEND_CRM_ATTACHMENT_DOWNLOAD_HOSTS").split(",").map(x=>x.trim().toLowerCase()).filter(Boolean)};
 const configured=uuid.test(config.approvedEmailId)&&/^[a-z0-9][a-z0-9.+_-]*@gmail\.com$/i.test(config.destination)&&!!config.readKey&&!!config.sendKey&&config.downloadHosts.length>0;
 const state=await db.from(table).select("outcome").eq("pilot",pilot).maybeSingle();
 if(state.error)return reply(503,{status:"claim_store_unavailable"});
 if(action==="status")return reply(200,{status:"qa_ready",enabled:config.enabled,configured,claim:state.data?.outcome||"none",release_authorized:false});
 if(!configured)return reply(503,{status:"not_configured"});
 if(action==="run"&&!config.enabled)return reply(403,{status:"disabled"});
 if(action==="run"&&state.data)return reply(200,{status:"already_claimed",outcome:state.data.outcome,release_authorized:false});
 let received;
 try{
  const r=await fetch("https://api.resend.com/emails/receiving/"+config.approvedEmailId,{headers:{Authorization:"Bearer "+config.readKey},redirect:"error",signal:AbortSignal.timeout(10000)});
  if(!r.ok)return reply(503,{status:"provider_unavailable"});
  received=await readBounded(r.body,2097152);
 }catch{return reply(503,{status:"provider_unavailable"});}
 // Never substitute header To for provider envelope data. If GET does not expose it, stop.
 if(!Array.isArray(received?.received_for))return reply(422,{status:"provider_envelope_unavailable",release_authorized:false});
 const event={type:"email.received",data:{email_id:received.id,received_for:received.received_for,subject:received.subject,attachments:received.attachments}};
 if(received.id!==config.approvedEmailId||received.subject!==subject||!eligible(event)||!Array.isArray(received.attachments)||received.attachments.length!==1||received.attachments[0]?.filename!==name||!uuid.test(received.attachments[0]?.id||""))return reply(422,{status:"fixture_mismatch",release_authorized:false});
 if(action==="inspect")return reply(200,{status:"fixture_route_verified",release_authorized:false});
 let claimed=false;
 try{
  const result=await forwardPilot({event,providerVerified:true,config,claimOnce:async()=>{
    const x=await db.from(table).insert({pilot,provider_email_id:config.approvedEmailId});
    if(x.error?.code==="23505")return false;
    if(x.error)throw Error("claim_store_unavailable");claimed=true;return true;
  }});
  if(claimed){
    const outcome=result.status==="accepted"?"accepted":"send_uncertain";
    const x=await db.from(table).update({outcome}).eq("pilot",pilot).eq("provider_email_id",config.approvedEmailId);
    if(x.error)return reply(503,{status:"outcome_not_persisted",claim_retained:true,release_authorized:false});
  }
  return reply(200,{...result,release_authorized:false});
 }catch{return reply(422,{status:"qa_blocked",claim_retained:claimed,release_authorized:false});}
});
