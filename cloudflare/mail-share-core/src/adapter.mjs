import {POLICY,ShareCore} from "./core.mjs";
import {verifyOperator,validKey,keyOk,newSession,digest,cookie,ttl} from "./auth.mjs";
const H={"Cache-Control":"no-store, private","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","X-Robots-Tag":"noindex, nofollow, noarchive","Content-Security-Policy":"default-src 'none'; frame-ancestors 'none'","Cross-Origin-Resource-Policy":"same-origin"};
const reply=(status,body)=>Response.json(body,{status,headers:H});
const bad=()=>reply(400,{status:"invalid"});
const unavailable=()=>reply(404,{status:"unavailable"});
const blocked=()=>reply(503,{status:"disabled"});
const fixtureHashes=new Map([[1024,"2bed9156aba1b147f6b0bb56d1bb3acea649ee3f2c234c9e50607bfea9c9f699"],[1048576,"3d76ea533c587bae5827279ee6c5dfe1278e0a81e260609333f11637b791df50"],[5242880,"04b1662e8d8158118e684bee917e9004e6e543524cfa52d96ec589156f793816"]]);
const modeOk=env=>(env.SHARE_MODE==="synthetic"||env.SHARE_MODE==="own")&&keyOk(env.ADMIN_KEY);
const routes=new Set(["/admin/share/api/login","/admin/share/api/logout","/admin/share/api/create","/admin/share/api/list","/admin/share/api/rotate","/admin/share/api/revoke","/api/redeem"]);
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,"0")).join("");
const random=n=>hex(crypto.getRandomValues(new Uint8Array(n)));
const hash=async t=>hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(t))));
const tokenOk=t=>typeof t==="string"&&/^[a-f0-9]{64}$/.test(t);
const slugOk=s=>typeof s==="string"&&s.length<=64&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s);
const isObject=o=>o!==null&&typeof o==="object"&&!Array.isArray(o);
const exact=(o,keys)=>isObject(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
function origin(env){try{const u=new URL(env.SHARE_ORIGIN);return u.protocol==="https:"&&u.origin===env.SHARE_ORIGIN?u.origin:null;}catch{return null;}}
function route(req,env){
 const expected=origin(env),u=new URL(req.url);
 if(env.SHARE_ENABLED!=="true"||!modeOk(env)||!expected)return {error:blocked()};
 if(u.origin!==expected||u.search||req.method!=="POST"||!routes.has(u.pathname))return {error:unavailable()};
 // Same-origin POST only: no CORS, cookies alone cannot authorize cross-site actions.
 if(req.headers.get("Origin")!==expected)return {error:unavailable()};
 return {path:u.pathname,expected};
}
async function readBounded(req,max){
 const len=req.headers.get("Content-Length");if(len!==null&&(!/^\d+$/.test(len)||Number(len)>max))throw Error("size");
 if(!req.body)throw Error("body");
 const reader=req.body.getReader(),parts=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>max){await reader.cancel();throw Error("size");}parts.push(value);}}
 finally{reader.releaseLock();}
 const out=new Uint8Array(total);let offset=0;for(const p of parts){out.set(p,offset);offset+=p.byteLength;}return out;
}
async function readJson(req){
 if(req.headers.get("Content-Type")?.split(";")[0]!=="application/json")throw Error("type");
 return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(await readBounded(req,1024)));
}
function link(expected,slug,token){return expected+"/descargar/"+slug+"#t="+token;}
const mapStatus={ready:200,ok:200,revoked:200,invalid:400,limit:429,conflict:409,unavailable:404};
function result(r){return reply(mapStatus[r.status]||503,r);}
const interval=3600000;
export class ShareVault {
 constructor(state,env){this.storage=state.storage;this.env=env;this.core=new ShareCore(state.storage);this.minute=-1;this.attempts=0;}
 allowPublic(now){const m=Math.floor(now/60000);if(m!==this.minute){this.minute=m;this.attempts=0;}return ++this.attempts<=30;}
 // Periodic alarm: always schedule before cleanup, so failures cannot lose the next cleanup.
 // This candidate intentionally keeps 24 alarm invocations/day after first upload; review before production.
 async alarm(){await this.storage.setAlarm(Date.now()+interval);await this.core.cleanup(Date.now());}
 async fetch(req){
  const u=new URL(req.url),expectedOrigin=origin(this.env);
  if(this.env.SHARE_ENABLED!=="true"||!modeOk(this.env)||u.origin!==expectedOrigin||u.search)return blocked();
  // Internal routes are never forwarded from the public entrypoint.
  if(u.pathname==="/__session/start"&&req.method==="POST"){
   const token=newSession(),now=Date.now();await this.storage.put("admin_session",{hash:await digest(token),keyHash:await digest(this.env.ADMIN_KEY),expires:now+ttl});
   return Response.json({status:"ok"},{headers:{...H,"Set-Cookie":cookie(token)}});
  }
  if(u.pathname==="/__session/check"&&req.method==="GET")return new Response(null,{status:await verifyOperator(req,this.env,this.storage)?204:403,headers:H});
  const r=route(req,this.env);if(r.error)return r.error;const {path,expected}=r,now=Date.now();
  if(path==="/admin/share/api/login")return unavailable();
  if(path!=="/api/redeem"&&!await verifyOperator(req,this.env,this.storage,now))return reply(403,{status:"forbidden"});
  if(path==="/api/redeem"&&!this.allowPublic(now))return reply(429,{status:"unavailable"});
  let input;
  try{
   if(path==="/admin/share/api/create"){
    if(req.headers.get("Content-Type")!=="application/pdf"||req.headers.get("X-Own-Document")!=="true")return bad();
    const filename=req.headers.get("X-Filename"),slug=req.headers.get("X-Document-Slug"),days=req.headers.get("X-Expiry-Days");
    if(!filename||filename.length>120||!slugOk(slug)||!["1","3","7"].includes(days))return bad();
    input={filename,slug,days:Number(days),own:true,bytes:await readBounded(req,POLICY.maxBytes)};
   }else input=await readJson(req);
  }catch{return bad();}
  try{
   if(path==="/admin/share/api/create"){
    // Schedule before storing any data. Do not overwrite an earlier scheduled cleanup.
    if(this.env.SHARE_MODE==="synthetic"){
     const expectedHash=fixtureHashes.get(input.bytes.length);
     if(!expectedHash||hex(new Uint8Array(await crypto.subtle.digest("SHA-256",input.bytes)))!==expectedHash)return bad();
    }
    const alarm=await this.storage.getAlarm();if(alarm===null||alarm>now+interval)await this.storage.setAlarm(now+interval);
    const token=random(32),id=random(16),created=await this.core.create({...input,id,hash:await hash(token),now});
    return created.status==="ready"?reply(201,{...created,link:link(expected,input.slug,token)}):result(created);
   }
   if(path==="/admin/share/api/logout"){if(!exact(input,[]))return bad();await this.storage.delete("admin_session");return Response.json({status:"ok"},{headers:{...H,"Set-Cookie":cookie("",true)}});}
   if(path==="/admin/share/api/list"){if(!exact(input,[]))return bad();return result(await this.core.list(now));}
   if(path==="/admin/share/api/revoke"){if(!exact(input,["id"]))return bad();return result(await this.core.revoke({id:input.id,now}));}
   if(path==="/admin/share/api/rotate"){
    if(!exact(input,["id","slug"])||!slugOk(input.slug))return bad();
    const token=random(32),rotated=await this.core.rotate({id:input.id,slug:input.slug,hash:await hash(token),now});
    return rotated.status==="ready"?reply(200,{...rotated,link:link(expected,input.slug,token)}):result(rotated);
   }
   if(!exact(input,["token","slug"])||!tokenOk(input.token)||!slugOk(input.slug))return unavailable();
   const d=await this.core.redeem({hash:await hash(input.token),slug:input.slug,now});
   return d.status==="ready"?new Response(d.bytes,{status:200,headers:{...H,"Content-Type":"application/pdf","Content-Disposition":'attachment; filename="'+d.filename+'"' }}):unavailable();
  }catch{return reply(503,{status:"unavailable"});}
 }
}

// Static assets are restricted to an explicit allowlist, never repository root.
const staticPaths=new Map([["/ui/client.mjs","text/javascript; charset=utf-8"],["/ui/admin/share.mjs","text/javascript; charset=utf-8"],["/ui/admin/login.mjs","text/javascript; charset=utf-8"],["/ui/admin/slug-policy.mjs","text/javascript; charset=utf-8"],["/ui/download/header.js","text/javascript; charset=utf-8"],["/ui/download/download.mjs","text/javascript; charset=utf-8"],["/theme/theme.css","text/css; charset=utf-8"],["/theme/theme.js","text/javascript; charset=utf-8"],["/assets/download/portrait-editorial.webp","image/webp"]]);
async function page(req,env){
 const u=new URL(req.url),expected=origin(env);
 if(env.SHARE_ENABLED!=="true"||!modeOk(env)||!expected)return blocked();
 if(u.origin!==expected)return unavailable();
 let path=u.pathname,type=staticPaths.get(path);
 if(path==="/admin/share/"){
  if(u.search)return unavailable();
  const check=await vault(env).fetch(new Request(expected+"/__session/check",{headers:{Cookie:req.headers.get("Cookie")||""}}));
  path=check.status===204?"/ui/admin/index.html":"/ui/admin/login.html";type="text/html; charset=utf-8";
 }else if(/^\/descargar\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path)&&path.slice(11).length<=64&&!u.search){
  path="/ui/download/index.html";type="text/html; charset=utf-8";
 }
 if(!type||!env.ASSETS)return unavailable();
 const asset=await env.ASSETS.fetch(new Request(expected+path,{method:"GET"}));
 if(!asset.ok)return unavailable();
 const h=new Headers(H);h.set("Content-Type",type);
 h.set("Content-Security-Policy","default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'");
 return new Response(asset.body,{status:200,headers:h});
}

const vault=env=>env.SHARE_VAULT.get(env.SHARE_VAULT.idFromName("private-vault-v1"));
export default {async fetch(req,env){
 if(req.method==="GET")return page(req,env);
 const r=route(req,env);if(r.error)return r.error;
 // Reject invalid login keys at edge before using the vault. No durable writes for guesses.
 if(r.path==="/admin/share/api/login"){
  let input;try{input=await readJson(req);}catch{return bad();}
  if(!exact(input,["key"])||!await validKey(input.key,env))return reply(403,{status:"forbidden"});
  return vault(env).fetch(new Request(r.expected+"/__session/start",{method:"POST"}));
 }
 return vault(env).fetch(req);
}};
