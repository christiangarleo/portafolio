// Synthetic-only provider QA. No Supabase client, no database, no storage access, no production credentials.
import { createShareBridge } from "./document-share-bridge.mjs";
const enc=new TextEncoder();
const owner="00000000-0000-4000-8000-000000000001",file="00000000-0000-4000-8000-000000000021";
const bytes=enc.encode("%PDF-1.4\nCGA synthetic provider QA fixture\n%%EOF\n");
const sha=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("");
const bridgeKey=Deno.env.get("CGA_SHARE_QA_BRIDGE_KEY"),referenceKey=Deno.env.get("CGA_SHARE_QA_REFERENCE_KEY"),operator=Deno.env.get("CGA_SHARE_QA_OPERATOR_KEY");
const valid=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
async function equal(a:string,b:string){const digest=async(s:string)=>new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(s)));const x=await digest(a),y=await digest(b);let d=0;for(let i=0;i<x.length;i++)d|=x[i]^y[i];return d===0;}
const row={id:file,user_id:owner,name:"CGA-SYNTHETIC-QA.pdf",mime:"application/pdf",size:bytes.length,sha,scan_sha:sha,scan_status:"clean",library_kind:"general",library_archived:false};
const db={
 auth:{async getUser(token:string){return valid(operator)&&valid(token)&&await equal(operator,token)?{data:{user:{id:owner,email:"qa@example.invalid"}}}:{error:true};}},
 from(table:string){const filters:Record<string,string>={};const q={select(){return q;},eq(k:string,v:string){filters[k]=v;return q;},async maybeSingle(){return {data:table==="portfolio_cv_admins"&&filters.user_id===owner?{user_id:owner,approved_email:"qa@example.invalid"}:table==="portfolio_crm_files"&&filters.id===file&&filters.user_id===owner?row:null};}};return q;},
 storage:{from(bucket:string){return {async download(path:string){return bucket==="cga-mail-files"&&path===owner+"/"+file?{data:new Blob([bytes])}:{error:true};}};}}
};
const handler=createShareBridge({db,bridgeKey,referenceKey});
const headers={"Cache-Control":"no-store, private","X-Content-Type-Options":"nosniff","X-Robots-Tag":"noindex, nofollow"};
const json=(status:number,body:unknown)=>Response.json(body,{status,headers});
Deno.serve(async(req:Request)=>{
 try{
  if(req.method!=="POST"||req.headers.has("Origin"))return json(403,{error:"forbidden"});
  if(!valid(operator)||!valid(bridgeKey)||!valid(referenceKey)||new Set([operator,bridgeKey,referenceKey]).size!==3)return json(503,{error:"QA not configured"});
  if(req.headers.get("content-type")?.split(";")[0]!=="application/json"||!req.body)return json(400,{error:"invalid"});
  const reader=req.body.getReader();let n=0;const chunks:Uint8Array[]=[];for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>2048){await reader.cancel();return json(413,{error:"too large"});}chunks.push(value);}
  const all=new Uint8Array(n);let offset=0;for(const chunk of chunks){all.set(chunk,offset);offset+=chunk.length;}
  const input=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(all));
  if(!input||typeof input!=="object"||Array.isArray(input))return json(400,{error:"invalid"});
  if(input.action==="share_issue"&&(input.file_id!==file||input.slug!=="qa-bridge"||input.days!==1))return json(400,{error:"synthetic fixture only"});
  if(input.action!=="share_issue"&&input.action!=="share_read")return json(403,{error:"forbidden"});
  const result=await handler(req,input);if(result.bytes)return new Response(result.bytes,{status:200,headers:{...headers,"Content-Type":"application/pdf"}});
  return json(result.status,result.body);
 }catch{return json(400,{error:"invalid"});}
});
