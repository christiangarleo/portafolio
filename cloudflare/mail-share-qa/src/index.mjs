import {POLICY,chunks,joinChunks,fixture,validToken,eligible,mayIssue} from "./policy.mjs";
const headers={"Cache-Control":"no-store, private","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","X-Robots-Tag":"noindex, nofollow, noarchive"};
const reply=(status,body)=>Response.json(body,{status,headers});
const unavailable=()=>reply(404,{status:"unavailable"});
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
const digest=async value=>hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value))));
async function allowed(req,env){
 if(env.QA_ENABLED!=="true"||typeof env.QA_SECRET!=="string"||env.QA_SECRET.length<32)return false;
 const auth=req.headers.get("Authorization")||"";
 if(auth.length>256||!auth.startsWith("Bearer "))return false;
 const [a,b]=await Promise.all([digest(auth.slice(7)),digest(env.QA_SECRET)]);
 let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;
}
const routes=new Set(["/qa/create","/qa/redeem","/qa/revoke","/qa/status"]);
async function bodyToken(req){
 if(req.headers.get("Content-Type")?.split(";")[0]!=="application/json")throw Error("type");
 const reader=req.body?.getReader();if(!reader)throw Error("body");let total=0,parts=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>512){await reader.cancel();throw Error("size");}parts.push(value);}}
 finally{reader.releaseLock();}
 const data=new Uint8Array(total);let offset=0;for(const p of parts){data.set(p,offset);offset+=p.length;}
 const obj=JSON.parse(new TextDecoder().decode(data));if(!obj||Object.keys(obj).length!==1||!validToken(obj.token))throw Error("token");return obj.token;
}
async function noBody(req){if(!req.body)return true;const r=req.body.getReader();try{const v=await r.read();if(!v.done){await r.cancel();return false;}return true;}finally{r.releaseLock();}}
async function purge(tx,meta){if(meta){for(let i=0;i<meta.count;i++)await tx.delete("chunk:"+i);}await tx.delete("meta");}
export class ShareQa {
 constructor(state,env){this.storage=state.storage;this.env=env;}
 async alarm(){await this.storage.transaction(async tx=>{const m=await tx.get("meta");if(m&&m.expires<=Date.now())await purge(tx,m);});}
 async fetch(req){
  if(!await allowed(req,this.env))return reply(403,{status:"disabled_or_unauthorized"});
  const url=new URL(req.url),path=url.pathname;if(req.method!=="POST"||url.search||!routes.has(path))return unavailable();
  let token;try{if(path==="/qa/redeem"||path==="/qa/revoke")token=await bodyToken(req);else if(!await noBody(req))return reply(400,{status:"invalid"});}catch{return reply(400,{status:"invalid"});}
  try{
   if(path==="/qa/create"){
    const now=Date.now(),newToken=hex(crypto.getRandomValues(new Uint8Array(32))),hash=await digest(newToken),bytes=fixture(),parts=chunks(bytes),expires=now+POLICY.ttlMs;
    const created=await this.storage.transaction(async tx=>{
     const last=await tx.get("last_issue"),old=await tx.get("meta");if(!mayIssue(last,now)||old&&old.expires>now)return false;
     await purge(tx,old);for(let i=0;i<parts.length;i++)await tx.put("chunk:"+i,parts[i]);await tx.put("meta",{hash,expires,requests:0,count:parts.length,size:bytes.length});await tx.put("last_issue",now);
     return true;
    });
    if(!created)return reply(429,{status:"qa_limit"});
    try{await this.storage.setAlarm(expires);}catch{await this.storage.transaction(async tx=>{const m=await tx.get("meta");if(m?.hash===hash)await purge(tx,m);});return reply(503,{status:"unavailable"});}
    return reply(201,{status:"ready",synthetic:true,token:newToken,expires_at:new Date(expires).toISOString(),bytes:bytes.length});
   }
   if(path==="/qa/status"){const meta=await this.storage.transaction(async tx=>{const m=await tx.get("meta");if(m&&m.expires<=Date.now()){await purge(tx,m);return null;}return m;});return reply(200,{status:meta?"ready":"empty",synthetic:true,requests:meta?.requests||0,expires_at:meta?new Date(meta.expires).toISOString():null});}
   const hash=await digest(token);
   if(path==="/qa/revoke"){const revoked=await this.storage.transaction(async tx=>{const m=await tx.get("meta");if(!m||m.hash!==hash)return false;await purge(tx,m);return true;});return revoked?reply(200,{status:"revoked"}):unavailable();}
   const bytes=await this.storage.transaction(async tx=>{
    const m=await tx.get("meta");if(!eligible(m,hash,Date.now()))return null;
    const parts=[];for(let i=0;i<m.count;i++)parts.push(await tx.get("chunk:"+i));const content=joinChunks(parts,m.size);await tx.put("meta",{...m,requests:m.requests+1});return content;
   });
   return bytes?new Response(bytes,{headers:{...headers,"Content-Type":"application/pdf","Content-Disposition":'attachment; filename="CGA-DEMO.pdf"'}}):unavailable();
  }catch{return reply(503,{status:"unavailable"});}
 }
}
export default {async fetch(req,env){
 if(!await allowed(req,env))return reply(403,{status:"disabled_or_unauthorized"});
 const u=new URL(req.url);if(req.method!=="POST"||u.search||!routes.has(u.pathname))return unavailable();
 return env.SHARE_QA.get(env.SHARE_QA.idFromName("synthetic-single-slot")).fetch(req);
}};
