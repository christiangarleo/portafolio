import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.57.0";
import {fileName,checkFileBytes,fileDigest} from "../portfolio-crm-mail/mail-format.js";
import {validToken,validUpload,planRedemption} from "./share-policy.mjs";
const env=(k:string)=>Deno.env.get(k)||"";
const db=createClient(env("SUPABASE_URL"),env("SUPABASE_SERVICE_ROLE_KEY"),{auth:{persistSession:false,autoRefreshToken:false}});
const TABLE="cga_mail_outbound_shares",BUCKET="cga-mail-outbound-share",MAX=5*1024*1024;
const origins=new Set(["https://christianarleo.com","https://www.christianarleo.com"]);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const enc=new TextEncoder();
const tokenHash=async(t:string)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(t))),b=>b.toString(16).padStart(2,"0")).join("");
const makeToken=()=>btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
async function input(req:Request,max:number){
 if(!req.body)throw Error("invalid");
 const reader=req.body.getReader(),chunks:Uint8Array[]=[];let n=0;
 try{for(;;){const {value,done}=await reader.read();if(done)break;n+=value.length;if(n>max){await reader.cancel();throw Error("too_large");}chunks.push(value);}}finally{reader.releaseLock();}
 const bytes=new Uint8Array(n);let p=0;for(const c of chunks){bytes.set(c,p);p+=c.length;}
 return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
}
async function actor(req:Request){
 const jwt=req.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];if(!jwt||jwt.length>8192)return null;
 const {data:{user},error}=await db.auth.getUser(jwt);if(error||!user?.email||!uuid.test(user.id))return null;
 const r=await db.from("portfolio_cv_admins").select("approved_email").eq("user_id",user.id).maybeSingle();
 return !r.error&&r.data?.approved_email?.toLowerCase()===user.email.toLowerCase()?user.id:null;
}
async function revoke(id:string,owner:string){
 const row=await db.from(TABLE).update({status:"revoked"}).eq("id",id).eq("owner_id",owner).select("id").maybeSingle();
 if(row.error||!row.data)return false;
 const removed=await db.storage.from(BUCKET).remove([owner+"/"+id]);
 if(removed.error)return false; // revoked but slot retained for retry
 const release=await db.from(TABLE).update({slot:null}).eq("id",id).eq("owner_id",owner).eq("status","revoked");
 return !release.error;
}
// Bounded cleanup only touches this dedicated outbound bucket and reserved rows.
// On normal admin activity, expired/revoked copies are removed without a separate scheduler.
async function cleanupExpired(owner?:string){
 const now=new Date().toISOString(),stale=new Date(Date.now()-3600000).toISOString();
 let query=db.from(TABLE).select("id,owner_id,status,created_at,expires_at").not("slot","is",null).or("status.eq.revoked,expires_at.lte."+now+",and(status.eq.pending,created_at.lte."+stale+")");
 if(owner)query=query.eq("owner_id",owner);
 const rows=await query.order("created_at",{ascending:true}).limit(owner?5:20);
 if(rows.error)return false;
 let ok=true;
 for(const row of rows.data||[]){
  if(!uuid.test(row.id)||!uuid.test(row.owner_id)||(owner&&row.owner_id!==owner)){ok=false;continue;}
  try{if(!await revoke(row.id,row.owner_id))ok=false;}catch{ok=false;}
 }
 return ok;
}
// Single administrative switch; no new manually configured secret.
async function sharingState(){
 const r=await db.from("cga_mail_share_cleanup_control").select("enabled,test_until").eq("id",true).maybeSingle();
 if(r.error||!r.data)return {general:false,testUntil:0,available:false};
 const general=r.data.enabled===true,until=Date.parse(r.data.test_until||"");
 const testUntil=Number.isFinite(until)&&until>Date.now()?until:0;
 return {general,testUntil,available:general||testUntil>0};
}
async function cleanupAuthorized(req:Request){
 const token=req.headers.get("x-cga-cleanup-token")||"";
 if(!/^[a-f0-9]{64}$/.test(token))return false;
 const r=await db.from("cga_mail_share_cleanup_control").select("token_hash").eq("id",true).maybeSingle();
 if(r.error||!r.data||! /^[a-f0-9]{64}$/.test(r.data.token_hash))return false;
 const expected=r.data.token_hash,actual=await tokenHash(token);
 let diff=0;for(let i=0;i<64;i++)diff|=actual.charCodeAt(i)^expected.charCodeAt(i);
 return diff===0;
}
Deno.serve(async req=>{
 const origin=req.headers.get("origin")||"";
 const headers:Record<string,string>={"Content-Type":"application/json","Cache-Control":"no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","Vary":"Origin"};
 if(origins.has(origin)){headers["Access-Control-Allow-Origin"]=origin;headers["Access-Control-Allow-Headers"]="authorization,apikey,content-type,x-client-info";headers["Access-Control-Allow-Methods"]="POST, OPTIONS";}
 const reply=(status:number,data:object)=>new Response(JSON.stringify(data),{status,headers});
 const action=new URL(req.url).searchParams.get("action");
 if(action==="cleanup"){
  if(req.method!=="POST"||origin)return reply(403,{status:"forbidden"});
  try{
   if(!await cleanupAuthorized(req))return reply(403,{status:"forbidden"});
   const done=await cleanupExpired();
   return reply(done?200:503,{status:done?"cleanup_complete":"cleanup_pending"});
  }catch{return reply(503,{status:"cleanup_pending"});}
 }
 if(req.method==="OPTIONS")return new Response(null,{status:origins.has(origin)?204:403,headers});
 if(req.method!=="POST"||!origins.has(origin))return reply(403,{status:"forbidden"});
 try{
  if(action==="redeem"){
   const x=await input(req,512);if(!validToken(x?.token))return reply(404,{status:"unavailable"});
   const mode=await sharingState();if(!mode.available)return reply(503,{status:"disabled"});
   const r=await db.from(TABLE).select("id,owner_id,filename,expires_at,redemptions,sha,size").eq("token_hash",await tokenHash(x.token)).eq("status","ready").gt("expires_at",new Date().toISOString()).maybeSingle();
   if(r.error||!r.data)return reply(404,{status:"unavailable"});
   const row=r.data;if(!mode.general&&(row.sha!=="911f89ed76c92f76995e49ba31b5649d52483a01f97ccaf022bd9a8e6bd9c628"||row.size!==603))return reply(404,{status:"unavailable"});
   const plan=planRedemption(row.redemptions,row.expires_at,Date.now());
   if(!plan||!uuid.test(row.id)||!uuid.test(row.owner_id))return reply(404,{status:"unavailable"});
   // Reserve issuance atomically before signing. Concurrent or failed reservations fail closed.
   const reserved=await db.rpc("reserve_cga_mail_share_download",{p_id:row.id,p_owner:row.owner_id,p_token_hash:await tokenHash(x.token),p_expected:row.redemptions});
   if(reserved.error||reserved.data!==true)return reply(404,{status:"unavailable"});
   const signed=await db.storage.from(BUCKET).createSignedUrl(row.owner_id+"/"+row.id,plan.seconds,{download:row.filename});
   if(signed.error||!signed.data?.signedUrl)return reply(404,{status:"unavailable"});
   return reply(200,{status:"ready",url:signed.data.signedUrl});
  }
  if(!["create","list","revoke","rotate"].includes(action||""))return reply(400,{status:"invalid"});
  const owner=await actor(req);if(!owner)return reply(403,{status:"forbidden"});
  const mode=await sharingState(),enabled=mode.available;
  const cleanup_ok=action==="list"||(action==="create"&&enabled)?await cleanupExpired(owner):true;
  if(action==="list"){
   const r=await db.from(TABLE).select("id,filename,size,expires_at,status,created_at,redemptions").eq("owner_id",owner).not("slot","is",null).order("created_at",{ascending:false}).limit(5);
   if(r.error)return reply(503,{status:"unavailable"});
   return reply(200,{status:"ok",enabled,test_mode:!mode.general&&enabled,cleanup_ok,items:r.data||[]});
  }
  if(action==="rotate"){
   if(!enabled)return reply(503,{status:"disabled"});
   const x=await input(req,512);if(!uuid.test(x?.id||""))return reply(400,{status:"invalid"});
   const now=new Date().toISOString();
   const r=await db.from(TABLE).select("id,token_hash,filename,sha,size,expires_at,redemptions").eq("id",x.id).eq("owner_id",owner).eq("status","ready").gt("expires_at",now).lt("redemptions",10).maybeSingle();
   if(r.error||!r.data)return reply(404,{status:"unavailable"});
   const row=r.data;
   if(!mode.general&&(row.filename!=="CGA-MAIL-05.3-QA.pdf"||row.size!==603||row.sha!=="911f89ed76c92f76995e49ba31b5649d52483a01f97ccaf022bd9a8e6bd9c628"))return reply(404,{status:"unavailable"});
   const token=makeToken(),hash=await tokenHash(token);
   // Replace only the token hash. Preserve expiry, reservations, bytes, and quota.
   const rotated=await db.from(TABLE).update({token_hash:hash}).eq("id",row.id).eq("owner_id",owner).eq("status","ready").eq("token_hash",row.token_hash).gt("expires_at",new Date().toISOString()).lt("redemptions",10).select("expires_at").maybeSingle();
   if(rotated.error||!rotated.data)return reply(409,{status:"unavailable"});
   return reply(200,{status:"ready",link:"https://christianarleo.com/descargar/#t="+token,expires_at:rotated.data.expires_at});
  }
  if(action==="revoke"){
   const x=await input(req,512);if(!uuid.test(x?.id||""))return reply(400,{status:"invalid"});
   const r=await db.from(TABLE).select("status,created_at").eq("id",x.id).eq("owner_id",owner).maybeSingle();
   if(r.error||!r.data)return reply(404,{status:"unavailable"});
   if(r.data.status==="pending"&&Date.now()-Date.parse(r.data.created_at)<900000)return reply(409,{status:"upload_in_progress"});
   const done=await revoke(x.id,owner);return reply(done?200:503,{status:done?"revoked":"cleanup_pending"});
  }
  if(!enabled)return reply(503,{status:"disabled"});
  const x=await input(req,mode.general?7000000:4096);
  if(!validUpload(x))return reply(400,{status:"invalid"});
  let filename:string,bytes:Uint8Array;
  try{
   const f=fileName(x.filename);if(f.mime!=="application/pdf")throw Error("type");filename=f.name;
   bytes=Uint8Array.from(atob(x.b64),c=>c.charCodeAt(0));
   if(bytes.length>MAX||!checkFileBytes(bytes,"application/pdf"))throw Error("bytes");
  }catch{return reply(400,{status:"invalid_pdf"});}
  const sha=await fileDigest(bytes);
  if(!mode.general&&(filename!=="CGA-MAIL-05.3-QA.pdf"||bytes.length!==603||sha!=="911f89ed76c92f76995e49ba31b5649d52483a01f97ccaf022bd9a8e6bd9c628"))return reply(400,{status:"invalid_pdf"});
  const id=crypto.randomUUID(),token=makeToken(),expires_at=new Date(mode.general?Date.now()+x.days*86400000:Math.min(Date.now()+899000,mode.testUntil)).toISOString(),token_hash=await tokenHash(token);
  let reserved=false;
  for(let slot=1;slot<=5;slot++){
   const r=await db.from(TABLE).insert({id,owner_id:owner,slot,filename,size:bytes.length,sha,token_hash,expires_at});
   if(!r.error){reserved=true;break;}
   if(r.error.code==="23514"&&!mode.general)return reply(409,{status:"share_limit"});
   if(r.error.code!=="23505")return reply(503,{status:"unavailable"});
  }
  if(!reserved)return reply(409,{status:"share_limit"});
  const upload=await db.storage.from(BUCKET).upload(owner+"/"+id,new Blob([bytes],{type:"application/pdf"}),{contentType:"application/pdf",upsert:false,cacheControl:"0"});
  if(upload.error){await revoke(id,owner);return reply(503,{status:"upload_failed"});}
  const ready=await db.from(TABLE).update({status:"ready"}).eq("id",id).eq("owner_id",owner).eq("status","pending").select("id").maybeSingle();
  if(ready.error||!ready.data){await revoke(id,owner);return reply(503,{status:"upload_failed"});}
  return reply(200,{status:"ready",link:"https://christianarleo.com/descargar/#t="+token,expires_at});
 }catch{return reply(503,{status:"unavailable"});}
});
