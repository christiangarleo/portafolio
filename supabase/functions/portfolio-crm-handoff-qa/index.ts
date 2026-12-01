import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.57.0";
import {handoffGmail} from "./qa-store.mjs";
const env=(k:string)=>Deno.env.get(k)||"";
const ref="1f2eb2f1-d5db-43bf-8d21-27af0f8be080",id="eac03e90-c93e-4d2f-be4f-1c92c7dd5e2d",table="cga_mail_handoff_053_qa",subject="CGA-MAIL-QA-045-BCC";
const reply=(status:number,data:object)=>new Response(JSON.stringify({...data,synthetic_only:true,release_authorized:false}),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
async function boundedBody(stream:ReadableStream<Uint8Array>|null,max:number){
 if(!stream)throw Error("body");
 const reader=stream.getReader(),chunks:Uint8Array[]=[];let n=0;
 try{for(;;){const {value,done}=await reader.read();if(done)break;n+=value.length;if(n>max){await reader.cancel();throw Error("size");}chunks.push(value);}}finally{reader.releaseLock();}
 const out=new Uint8Array(n);let offset=0;for(const c of chunks){out.set(c,offset);offset+=c.length;}return out;
}
async function authorized(req:Request){
 const token=env("CGA_MAIL_HANDOFF_QA_TEST_TOKEN"),given=req.headers.get("x-cga-qa-token")||"";
 if(token.length<32||token.length>256||given.length<32||given.length>256)return false;
 const e=new TextEncoder(),msg=e.encode("CGA-MAIL-HANDOFF-053");
 const key=await crypto.subtle.importKey("raw",e.encode(token),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
 const other=await crypto.subtle.importKey("raw",e.encode(given),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 return crypto.subtle.verify("HMAC",key,await crypto.subtle.sign("HMAC",other,msg),msg);
}
Deno.serve(async req=>{
 if(req.method!=="POST")return reply(405,{status:"method"});
 if(!await authorized(req))return reply(403,{status:"forbidden"});
 let input;try{input=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(await boundedBody(req.body,256)));}catch{return reply(400,{status:"invalid"});}
 if(!input||Object.keys(input).length!==1||input.action!=="run")return reply(400,{status:"invalid"});
 const url=env("SUPABASE_URL"),service=env("SUPABASE_SERVICE_ROLE_KEY"),readKey=env("RESEND_CRM_INBOUND_API_KEY");
 if(url!=="https://gprhevdotoykofrxbufv.supabase.co"||!service||!readKey)return reply(503,{status:"configuration"});
 const db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 let stage="claim";
 try{
  const prior=await db.from(table).select("status").eq("inbound_id",ref).maybeSingle();
  if(prior.error)throw Error("claim");
  if(prior.data)return reply(200,{status:"already_claimed",outcome:prior.data.status});
  stage="inbound";
  const row=await db.from("portfolio_crm_inbound").select("id,attachment_count,subject").eq("id",ref).eq("provider_email_id",id).maybeSingle();
  if(row.error||row.data?.id!==ref||row.data.attachment_count!==1||row.data.subject!==subject)return reply(422,{status:"fixture_mismatch"});
  stage="provider";
  const response=await fetch("https://api.resend.com/emails/receiving/"+id,{headers:{Authorization:"Bearer "+readKey},redirect:"error",signal:AbortSignal.timeout(8000)});
  if(!response.ok)return reply(503,{status:"provider_unavailable"});
  const received=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(await boundedBody(response.body,2097152)));
  if(received.id!==id||received.subject!==subject||!Array.isArray(received.received_for)||received.received_for.length!==1||received.received_for[0]!=="hola@christianarleo.com"||!Array.isArray(received.attachments)||received.attachments.length!==1||received.attachments[0]?.id!=="86a3a1b4-bedf-4a9f-ae39-06a9850dae89"||received.attachments[0]?.filename!=="CGA-MAIL-QA-045.txt")return reply(422,{status:"fixture_mismatch"});
  // Real authenticated provider GET substitutes for the signed webhook in this isolated fixture test only.
  const event={type:"email.received",data:{email_id:id,received_for:received.received_for,subject:received.subject,from:received.from}};
  stage="adapter";
  const outcome=await handoffGmail({db,event,row:row.data,boundedBody});
  const verified=await db.from(table).select("status").eq("inbound_id",ref).maybeSingle();
  if(verified.error)throw Error("claim_verify");
  return reply(200,{status:outcome,claim:verified.data?.status||"none",fixture_sha_verified:outcome==="accepted"||outcome==="send_uncertain",production_changed:false});
 }catch{return reply(503,{status:"qa_blocked",stage});}
});
