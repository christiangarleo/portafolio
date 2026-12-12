import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.0";
import {deliverMail} from "./delivery.mjs";
import {readSenderName} from "./sender-identity.mjs";
const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
const origins=new Set(["https://christianarleo.com","https://www.christianarleo.com"]);
Deno.serve(async req=>{
 const origin=req.headers.get("origin")||"";
 const headers={"Access-Control-Allow-Origin":origins.has(origin)?origin:"https://christianarleo.com","Access-Control-Allow-Headers":"authorization, apikey, x-client-info, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store","Content-Type":"application/json","Vary":"Origin"};
 const reply=(status:number,data:object)=>new Response(JSON.stringify(data),{status,headers});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST"||(origin&&!origins.has(origin)))return reply(403,{status:"forbidden"});
 const token=req.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
 if(!token)return reply(401,{status:"unauthorized"});
 const {data:{user},error:authError}=await db.auth.getUser(token);
 if(authError||!user?.email)return reply(401,{status:"unauthorized"});
 const member=await db.from("portfolio_cv_admins").select("approved_email").eq("user_id",user.id).maybeSingle();
 if(member.error||!member.data||member.data.approved_email.toLowerCase()!==user.email.toLowerCase())return reply(403,{status:"forbidden"});
 const key=Deno.env.get("RESEND_CRM_API_KEY");
 // Never silently switch to an alternate From address.
 if(!key||Deno.env.get("PORTFOLIO_CRM_MAIL_ENABLED")!=="true")return reply(200,{status:"sender_not_configured"});
 let input;
 try{const raw=await req.text();if(raw.length>24000)return reply(413,{status:"invalid"});input=JSON.parse(raw);}catch{return reply(400,{status:"invalid"});}
 const multiRecipientEnabled=Deno.env.get("PORTFOLIO_CRM_MULTI_RECIPIENT_ENABLED")==="true";
 if(input?.action==="capabilities")return reply(200,{status:"ok",multi_recipient:multiRecipientEnabled});
 return deliverMail({db,user,input,key,filesEnabled:Deno.env.get("PORTFOLIO_CRM_FILES_ENABLED")==="true",reply,multiRecipientEnabled,loadSenderName:(actor:string,sender:string)=>readSenderName(db,actor,sender)});
});
