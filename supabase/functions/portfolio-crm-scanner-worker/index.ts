// PILOT DEPLOYMENT: real attachment processing is hard-disabled. No quarantine changes.
const REAL_PROCESSING_ALLOWED = false;
import { createClient } from "npm:@supabase/supabase-js@2.57.0";
import { classifyScannerResponse } from "./scanner-contract.mjs";
const url="https://cga-mail-scanner.onrender.com/v1/scan";
const max=5*1024*1024, maxResponse=256*1024;
const enc=new TextEncoder();
const digest=async (b:Uint8Array)=>new Uint8Array(await crypto.subtle.digest("SHA-256",b));
const hex=(b:Uint8Array)=>Array.from(b,x=>x.toString(16).padStart(2,"0")).join("");
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const shaPattern=/^[0-9a-f]{64}$/;
const reply=(status:number,data:object)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
async function authorized(req:Request,secret="CGA_SCANNER_JOB_TOKEN",header="X-CGA-Job-Token"){
 const key=Deno.env.get(secret)||"";
 const input=req.headers.get(header)||"";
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
async function scanBytes(bytes:Uint8Array,size:number,sha:string,token:string,signal:AbortSignal){
 const hash=hex(await digest(bytes));
 if(bytes.length!==size||bytes.length>max||hash!==sha)return {state:"incomplete",resultSha:null,integrity:false,eicarRule:false};
 const res=await fetch(url,{method:"POST",redirect:"error",signal,headers:{
  Authorization:"Bearer "+token,"Content-Type":"application/octet-stream","X-Content-SHA256":hash},body:bytes});
 if(!res.ok){await res.body?.cancel();throw Error("scanner_http");}
 const r=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(await readBounded(res,maxResponse)));
 const verdict=classifyScannerResponse(r,hash);
 return {...verdict,integrity:r?.sha256===hash,eicarRule:Array.isArray(r?.matches)&&r.matches.some((m:{identifier?:string;meta?:{author?:string}})=>m?.identifier==="Multi_EICAR_ac8f42d6"&&m?.meta?.author==="Elastic Security")};
}
async function synthetic(req:Request){
 if(!(await authorized(req,"CGA_SCANNER_PROBE_TOKEN","X-CGA-Probe-Token")))return reply(401,{status:"unauthorized"});
 if(req.headers.get("X-CGA-Mode")==="status")return reply(200,{status:"disabled",real_processing:false,scheduler:false,mode:"pilot"});
 const token=Deno.env.get("CGA_SCANNER_TOKEN")||"";
 if(token.length<32)return reply(503,{status:"scanner_not_configured"});
 // Fixed fixtures only; request body cannot select files, URLs, or bytes.
 const fixtures=[
  {name:"control",data:enc.encode("CGA synthetic control"),expected:"no_match"},
  {name:"eicar",data:enc.encode("X5O!P%@AP[4"+String.fromCharCode(92)+"PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"),expected:"match"},
 ];
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),115000);
 const started=Date.now(),results=[];
 try{
  const data=fixtures[0].data;
  const bad=await scanBytes(data,data.length,"0".repeat(64),token,controller.signal);
  results.push({test:"invalid_sha_local",pass:bad.state==="incomplete"&&!bad.integrity});
  for(const fixture of fixtures){
   const start=Date.now(),sha=hex(await digest(fixture.data));
   const r=await scanBytes(fixture.data,fixture.data.length,sha,token,controller.signal);
   const pass=r.state===fixture.expected&&r.integrity&&r.resultSha===sha&&(fixture.expected!=="match"||r.eicarRule);
   results.push({test:fixture.name,pass,integrity:r.integrity,verdict:r.state,elapsed_ms:Date.now()-start});
   if(!pass)return reply(502,{status:"fail",mode:"synthetic_only",real_processing:false,results});
  }
  return reply(results.every(r=>r.pass)?200:502,{status:results.every(r=>r.pass)?"pass":"fail",mode:"synthetic_only",real_processing:false,results,elapsed_ms:Date.now()-started});
 }catch{return reply(502,{status:controller.signal.aborted?"scanner_timeout":"scanner_unavailable",mode:"synthetic_only",real_processing:false,results});}
 finally{clearTimeout(timer);}
}

Deno.serve(async(req)=>{
 if(req.method!=="POST")return reply(405,{status:"method_not_allowed"});
 const mode=req.headers.get("X-CGA-Mode");
 if(mode==="synthetic"||mode==="status")return synthetic(req);
 if(!(await authorized(req)))return reply(401,{status:"unauthorized"});
 // Two independent gates. This build cannot process real data even if a secret is set.
 if(!REAL_PROCESSING_ALLOWED||Deno.env.get("CGA_SCANNER_SHADOW_ENABLED")!=="true")return reply(200,{status:"disabled",real_processing:false});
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
  const verdict=await scanBytes(bytes,job.size,job.sha,token,controller.signal);
  state=verdict.state;resultSha=verdict.resultSha;
 }catch{/* retry without logging sensitive input */}finally{clearTimeout(timer);}
 const f=await db.rpc("finish_portfolio_crm_remote_scan",{p_file:job.file_id,p_lease:job.lease_id,p_state:state,p_sha:resultSha});
 if(f.error||f.data!==true)return reply(503,{status:"finish_error"});
 return reply(200,{status:"recorded",verdict:state,mode:"shadow"});
});
