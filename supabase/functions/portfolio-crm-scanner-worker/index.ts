// REVIEW ONLY: not deployed. Shadow inspection, no change to scan_status.
import { createClient } from "npm:@supabase/supabase-js@2.57.0";
const url="https://cga-mail-scanner.onrender.com/v1/scan";
const max=5*1024*1024, maxResponse=256*1024;
const enc=new TextEncoder();
const digest=async (b:Uint8Array)=>new Uint8Array(await crypto.subtle.digest("SHA-256",b));
const hex=(b:Uint8Array)=>Array.from(b,x=>x.toString(16).padStart(2,"0")).join("");
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const shaPattern=/^[0-9a-f]{64}$/;
const reply=(status:number,data:object)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
async function authorized(req:Request){
 const key=Deno.env.get("CGA_SCANNER_JOB_TOKEN")||"";
 const input=req.headers.get("X-CGA-Job-Token")||"";
 if(!/^[a-z0-9]{64}$/.test(key)||!/^[a-z0-9]{64}$/.test(input))return false;
 const [a,b]=await Promise.all([digest(enc.encode(key)),digest(enc.encode(input))]);
 let diff=0;for(let i=0;i<a.length;i++)diff|=a[i]^b[i];return diff===0;
}
async function readBounded(res:Response,limit:number){
 if(!res.body)throw Error("missing_body");
 const reader=res.body.getReader();const chunks:Uint8Array[]=[];let n=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>limit)throw Error("body_limit");chunks.push(value);}}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 const data=new Uint8Array(n);let i=0;for(const c of chunks){data.set(c,i);i+=c.length;}return data;
}
Deno.serve(async(req)=>{
 if(req.method!=="POST")return reply(405,{status:"method_not_allowed"});
 if(!(await authorized(req)))return reply(401,{status:"unauthorized"});
 // Independent feature flag; never claim jobs when disabled.
 if(Deno.env.get("CGA_SCANNER_SHADOW_ENABLED")!=="true")return reply(200,{status:"disabled"});
 const base=Deno.env.get("SUPABASE_URL")||"",key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"",token=Deno.env.get("CGA_SCANNER_TOKEN")||"";
 if(!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(base)||!key||token.length<32)return reply(503,{status:"not_configured"});
 const db=createClient(base,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const c=await db.rpc("claim_portfolio_crm_remote_scan");
 if(c.error||!Array.isArray(c.data)||c.data.length>1)return reply(503,{status:"claim_error"});
 if(!c.data.length)return reply(200,{status:"idle"});
 const job=c.data[0];
 if(!uuid.test(job.file_id)||!uuid.test(job.user_id)||!uuid.test(job.lease_id)||!shaPattern.test(job.sha)||!Number.isInteger(job.size)||job.size<1||job.size>max)return reply(503,{status:"invalid_claim"});
 let state="retry",resultSha:string|null=null;
 const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),115000);
 try{
  const object=await fetch(base+"/storage/v1/object/authenticated/cga-mail-files/"+job.user_id+"/"+job.file_id,{
   headers:{apikey:key,Authorization:"Bearer "+key},redirect:"error",signal:controller.signal});
  if(!object.ok){await object.body?.cancel();throw Error("storage_error");}
  const bytes=await readBounded(object,max);
  const hash=hex(await digest(bytes));
  if(bytes.length!==job.size||hash!==job.sha){state="incomplete";}
  else{
   const res=await fetch(url,{method:"POST",redirect:"error",signal:controller.signal,headers:{
    Authorization:"Bearer "+token,"Content-Type":"application/octet-stream","X-Content-SHA256":hash},body:bytes});
   if(!res.ok){await res.body?.cancel();throw Error("scanner_http");}
   const r=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(await readBounded(res,maxResponse)));
   if(r?.sha256!==hash||r?.version!=="0.1.0-pilot"||!Array.isArray(r.matches))throw Error("invalid_response");
   if(r.status==="match"&&r.matches.length>0&&r.matches.every((m:unknown)=>typeof (m as {identifier?:unknown})?.identifier==="string")){
    state="match";resultSha=hash;
   }else if(r.status==="no_match"&&r.matches.length===0){state="no_match";resultSha=hash;}
   else if(r.status==="incomplete"){state="incomplete";}
   else throw Error("invalid_verdict");
  }
 }catch{/* retry without logging sensitive input */}finally{clearTimeout(timer);}
 const f=await db.rpc("finish_portfolio_crm_remote_scan",{p_file:job.file_id,p_lease:job.lease_id,p_state:state,p_sha:resultSha});
 if(f.error||f.data!==true)return reply(503,{status:"finish_error"});
 return reply(200,{status:"recorded",verdict:state,mode:"shadow"});
});
