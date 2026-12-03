import {ShareCore} from "../src/core.mjs";
import {fixture,sizes} from "./fixture.mjs";
const H={"Cache-Control":"no-store, private","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex, nofollow","Content-Security-Policy":"default-src 'none'; frame-ancestors 'none'"};
const json=(status,body)=>Response.json(body,{status,headers:H});
const deny=()=>json(403,{status:"disabled_or_unauthorized"});
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,"0")).join("");
const digest=async t=>hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(t))));
const random=n=>hex(crypto.getRandomValues(new Uint8Array(n)));
const tokenOk=t=>typeof t==="string"&&/^[a-f0-9]{64}$/.test(t);
const idOk=t=>typeof t==="string"&&/^[a-f0-9]{32}$/.test(t);
const routes=new Set(["/qa/create","/qa/redeem","/qa/revoke","/qa/status"]);
async function allowed(req,env){
 if(env.QA_ENABLED!=="true"||typeof env.QA_SECRET!=="string"||env.QA_SECRET.length<32)return false;
 const auth=req.headers.get("Authorization")||"";if(auth.length>256||!auth.startsWith("Bearer "))return false;
 const [a,b]=await Promise.all([digest(auth.slice(7)),digest(env.QA_SECRET)]);let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;
}
function pathOf(req){const u=new URL(req.url);return req.method==="POST"&&!u.search&&routes.has(u.pathname)?u.pathname:null;}
async function input(req){
 if(req.headers.get("Content-Type")?.split(";")[0]!=="application/json"||!req.body)throw Error("type");
 const r=req.body.getReader(),out=new Uint8Array(512);let total=0;try{while(true){const {done,value}=await r.read();if(done)break;if(total+value.length>out.length){await r.cancel();throw Error("size");}out.set(value,total);total+=value.length;}}finally{r.releaseLock();}
 const o=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(out.subarray(0,total)));if(!o||typeof o!=="object"||Array.isArray(o))throw Error("object");return o;
}
const exact=(o,keys)=>Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const lifetime=5*60*1000;
export class RemoteVault {
 constructor(state,env){this.storage=state.storage;this.env=env;this.core=new ShareCore(state.storage);this.queue=Promise.resolve();}
 // Serialize the limited synthetic session, including alarm cleanup.
 serial(fn){const p=this.queue.then(fn);this.queue=p.catch(()=>{});return p;}
 async purge(){const now=Date.now(),list=await this.core.list(now);for(const m of list.items)await this.core.revoke({id:m.id,now});}
 async alarm(){return this.serial(async()=>{await this.purge();});}
 async fetch(req){
  if(!await allowed(req,this.env))return deny();const path=pathOf(req);if(!path)return json(404,{status:"unavailable"});
  let o;try{o=await input(req);}catch{return json(400,{status:"invalid"});}
  return this.serial(async()=>{
   try{
    const now=Date.now();let session=await this.storage.get("remote_qa_session");
    if(session&&now>=session.deadline){await this.purge();if(path!=="/qa/status")return json(410,{status:"session_expired"});}
    if(path==="/qa/status"){if(!exact(o,[]))return json(400,{status:"invalid"});const d=await this.core.list(now);return json(200,{status:"ok",synthetic:true,session:session?"used":"new",deadline:session?.deadline||null,items:d.items});}
    if(path==="/qa/create"){
     if(!exact(o,["size"])||!sizes.includes(o.size))return json(400,{status:"invalid"});
     const list=await this.core.list(now);if(list.items.length)return json(429,{status:"one_active_fixture"});
     if(!session){session={deadline:now+lifetime,issued:0};await this.storage.setAlarm(session.deadline);await this.storage.put("remote_qa_session",session);}
     if(session.issued>=4)return json(429,{status:"session_limit"});
     session.issued++;await this.storage.put("remote_qa_session",session);
     const {bytes,expected}=fixture(o.size),token=random(32),id=random(16),slug="qa-"+o.size;
     const d=await this.core.create({id,hash:await digest(token),filename:"CGA-QA-"+o.size+".pdf",slug,days:1,own:true,bytes,now});
     if(d.status!=="ready")return json(429,{status:d.status});
     return json(201,{status:"ready",synthetic:true,id,token,slug,bytes:o.size,sha256:expected,deadline:session.deadline});
    }
    if(path==="/qa/revoke"){if(!exact(o,["id"])||!idOk(o.id))return json(400,{status:"invalid"});const d=await this.core.revoke({id:o.id,now});return json(d.status==="revoked"?200:404,d);}
    if(!exact(o,["token","slug"])||!tokenOk(o.token)||!/^qa-(1024|1048576|5242880)$/.test(o.slug))return json(400,{status:"invalid"});
    if(!session)return json(404,{status:"unavailable"});
    const d=await this.core.redeem({hash:await digest(o.token),slug:o.slug,now});
    return d.status==="ready"?new Response(d.bytes,{headers:{...H,"Content-Type":"application/pdf","Content-Disposition":'attachment; filename="'+d.filename+'"'}}):json(404,{status:"unavailable"});
   }catch{return json(503,{status:"unavailable"});}
  });
 }
}
export default {async fetch(req,env){
 if(!await allowed(req,env))return deny();if(!pathOf(req))return json(404,{status:"unavailable"});
 return env.REMOTE_VAULT.get(env.REMOTE_VAULT.idFromName("one-synthetic-session-v1")).fetch(req);
}};
