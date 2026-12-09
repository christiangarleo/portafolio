// Actual Deno runtime and exact TypeScript entrypoints; auth/DB replaced by explicit
// fixture import map. No network permission. Deno.serve registration intercepted,
// Request/Response, Web Crypto, body streams and handler code run unmodified.
import {fixture} from "./deno-edge-db.ts";
function eq(a:unknown,b:unknown){if(a!==b)throw Error(JSON.stringify({actual:a,expected:b}));}
const origin="https://christianarleo.com",url="http://fixture.invalid";
const secretBytes=new Uint8Array(32).fill(42);
Deno.test("exact Edge handlers in Deno with isolated auth and webhook fixtures",async()=>{
 const env:Record<string,string>={SUPABASE_URL:url,SUPABASE_SERVICE_ROLE_KEY:"fixture-only",RESEND_CRM_API_KEY:"fixture-only",PORTFOLIO_CRM_MAIL_ENABLED:"true",PORTFOLIO_CRM_MULTI_RECIPIENT_ENABLED:"false",RESEND_CRM_INBOUND_WEBHOOK_SECRET:"whsec_"+btoa(String.fromCharCode(...secretBytes)),RESEND_CRM_INBOUND_ATTACHMENTS_ENABLED:"false",PORTFOLIO_CRM_FILES_ENABLED:"false"};
 for(const [k,v] of Object.entries(env))Deno.env.set(k,v);
 const handlers:((r:Request)=>Promise<Response>|Response)[]=[];
 const serve=Deno.serve,realFetch=globalThis.fetch;
 Object.defineProperty(Deno,"serve",{configurable:true,writable:true,value:(h:typeof handlers[number])=>{handlers.push(h);return {}}});
 globalThis.fetch=()=>{throw Error("unexpected outbound network")};
 try{
  await import("../supabase/functions/portfolio-crm-mail/index.ts");
  await import("../supabase/functions/portfolio-crm-scheduled/index.ts");
  await import("../supabase/functions/portfolio-crm-inbound/index.ts");
  eq(handlers.length,3);
  const [mail,schedule,inbound]=handlers;
  const request=(body:unknown,token?:string,site=origin)=>new Request(url,{method:"POST",headers:{"content-type":"application/json",origin:site,...(token?{authorization:"Bearer "+token}:{})},body:JSON.stringify(body)});
  const expect=async(h:typeof handlers[number],r:Request,status:number,code:string)=>{const response=await h(r);eq(response.status,status);const data=await response.json();eq(data.status,code);return data;};
  for(const h of [mail,schedule]){
   await expect(h,request({action:"capabilities"}),401,"unauthorized");
   await expect(h,request({action:"capabilities"},"invalid"),401,"unauthorized");
   await expect(h,request({action:"capabilities"},"fixture-other"),403,"forbidden");
   await expect(h,request({action:"capabilities"},"fixture-admin","https://untrusted.example.invalid"),403,"forbidden");
   await expect(h,request({action:"capabilities"},"fixture-admin"),200,"ok");
  }
  const list=await expect(schedule,request({action:"list"},"fixture-admin"),200,"ok");
  eq(list.items.length,1);eq(Object.hasOwn(list.items[0],"recipient_groups"),false);
  const detail=await expect(schedule,request({action:"lookup",id:"a1000000-0000-4000-8000-000000000001"},"fixture-admin"),200,"ok");
  eq(detail.items[0].recipient_groups.bcc[0],"hidden@example.invalid");
  const missing=await expect(schedule,request({action:"lookup",id:"a1000000-0000-4000-8000-000000000002"},"fixture-admin"),200,"ok");eq(missing.items.length,0);
  eq(fixture.queries.filter(q=>q.table==="portfolio_crm_scheduled_mail").every(q=>q.filters.actor_id===fixture.actor),true);
  await expect(inbound,new Request(url,{method:"GET"}),405,"method");
  await expect(inbound,new Request(url,{method:"POST",body:"{}"}),401,"invalid_signature");
  const payload=JSON.stringify({type:"fixture.ignored"}),ts=String(Math.floor(Date.now()/1000)),id="fixture-event";
  const key=await crypto.subtle.importKey("raw",secretBytes,{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const sig=await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(id+"."+ts+"."+payload));
  const headers={"svix-id":id,"svix-timestamp":ts,"svix-signature":"v1,"+btoa(String.fromCharCode(...new Uint8Array(sig)))};
  await expect(inbound,new Request(url,{method:"POST",headers,body:payload}),200,"ignored");
  await expect(inbound,new Request(url,{method:"POST",headers,body:payload+" "}),401,"invalid_signature");
 }finally{
  Object.defineProperty(Deno,"serve",{configurable:true,writable:true,value:serve});
  globalThis.fetch=realFetch;
  for(const k of Object.keys(env))Deno.env.delete(k);
 }
});
