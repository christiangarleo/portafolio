import {POLICY,pdfShape,ShareCore,syncCleanupAlarm} from "./core.mjs";
import {verifyOperator,validKey,credentialOk,keyOk,passwordOk,passwordMode,credentialTag,newSession,digest,equal,cookie,ttl,readCookie} from "./auth.mjs";
const H={"Cache-Control":"no-store, private","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","X-Robots-Tag":"noindex, nofollow, noarchive","Content-Security-Policy":"default-src 'none'; frame-ancestors 'none'","Cross-Origin-Resource-Policy":"same-origin"};
const reply=(status,body)=>Response.json(body,{status,headers:H});
const bad=()=>reply(400,{status:"invalid"});
const unavailable=()=>reply(404,{status:"unavailable"});
const blocked=()=>reply(503,{status:"disabled"});
const fixtureHashes=new Map([[1024,"2bed9156aba1b147f6b0bb56d1bb3acea649ee3f2c234c9e50607bfea9c9f699"],[1048576,"3d76ea533c587bae5827279ee6c5dfe1278e0a81e260609333f11637b791df50"],[5242880,"04b1662e8d8158118e684bee917e9004e6e543524cfa52d96ec589156f793816"]]);
const modeOk=env=>env.SHARE_MODE==="synthetic"||env.SHARE_MODE==="own";
// Log only fixed diagnostic categories, never values, lengths or submitted credentials.
function authConfigError(env){
 if(!keyOk(env.ADMIN_KEY))console.warn("CGA_AUTH_CONFIG: ADMIN_KEY missing or invalid");
 if(passwordMode(env)&&!passwordOk(env.ADMIN_PASSWORD))console.warn("CGA_AUTH_CONFIG: ADMIN_PASSWORD invalid format");
 return reply(503,{status:"auth_unavailable"});
}
const routes=new Set(["/admin/share/api/login","/admin/share/api/logout","/admin/share/api/create","/admin/share/api/list","/admin/share/api/rotate","/admin/share/api/revoke","/api/redeem","/api/clean-info","/api/clean-redeem"]);
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,"0")).join("");
const random=n=>hex(crypto.getRandomValues(new Uint8Array(n)));
const hash=async t=>hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(t))));
const tokenOk=t=>typeof t==="string"&&/^[a-f0-9]{64}$/.test(t);
const BRIDGE_PATH="/api/bridge/create",BRIDGE_PATHS=new Set([BRIDGE_PATH,"/api/bridge/list","/api/bridge/rotate","/api/bridge/revoke","/api/bridge/revoke-file"]),BRIDGE_URL="https://gprhevdotoykofrxbufv.supabase.co/functions/v1/portfolio-cv-portal";
async function bridgeAuthorized(req,env){
 const supplied=req.headers.get("X-CGA-Bridge-Key");
 return env.SHARE_ENABLED==="true"&&env.SHARE_MODE==="own"&&tokenOk(env.SHARE_BRIDGE_KEY)&&tokenOk(supplied)&&!req.headers.has("Origin")&&req.method==="POST"&&equal(await hash(supplied),await hash(env.SHARE_BRIDGE_KEY));
}
// Workers with the pinned compatibility date do not implement redirect:"error".
 // Manual redirect mode never forwards the bridge credential to a Location URL.
export async function fetchReference(reference,env,fetcher=fetch){
 if(!tokenOk(env.SHARE_BRIDGE_KEY))throw Error("bridge disabled");
 const response=await fetcher(BRIDGE_URL,{method:"POST",headers:{"Content-Type":"application/json","X-CGA-Bridge-Key":env.SHARE_BRIDGE_KEY,"Cache-Control":"no-store","User-Agent":"CGA-Share/1.0"},body:JSON.stringify({action:"share_read",reference}),redirect:"manual",signal:AbortSignal.timeout(15000)});
 if(response.status!==200||response.redirected||response.headers.get("Content-Type")!=="application/pdf")throw Error("reference unavailable");
 return readBounded(response,POLICY.maxBytes);
}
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
const accessOk=v=>["private","public","protected"].includes(v);
const publicPath=path=>/^\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path)&&path.length<=65&&!["/admin","/api","/ui","/theme","/assets","/descargar","/robots","/favicon","/cdn-cgi"].includes(path);
const codeOk=v=>typeof v==="string"&&/^[a-f0-9]{32}$/.test(v);
const publicRoute=path=>["/api/redeem","/api/clean-info","/api/clean-redeem"].includes(path);
const issuedLink=(expected,item,token)=>item.access==="public"?{link:expected+"/"+item.slug}:item.access==="protected"?{link:expected+"/"+item.slug,code:token.slice(0,32)}:{link:link(expected,item.slug,token)};
const cleanInput=(path,input)=>path==="/api/clean-info"?exact(input,["slug"])&&slugOk(input.slug):exact(input,["slug","code"])&&slugOk(input.slug)&&(input.code===null||codeOk(input.code));
const mapStatus={ready:200,ok:200,revoked:200,invalid:400,limit:429,conflict:409,unavailable:404};
function result(r){return reply(mapStatus[r.status]||503,r);}
const interval=3600000;
// Best-effort, bounded isolate-local throttling. Not a global quota or DDoS guarantee.
// Use Cloudflare's connecting IP when present; missing/invalid values share a bucket.
const edgeLimits={login:[8,60],redeem:[30,120],admin:[60,120]};
export function createEdgeGuard(clock=Date.now){
 let minute=-1,buckets=new Map(),totals=new Map();
 return (req,kind)=>{
  const m=Math.floor(clock()/60000);
  if(m!==minute){minute=m;buckets.clear();totals.clear();}
  const [perIp,global]=edgeLimits[kind];
  const raw=req.headers.get("CF-Connecting-IP")||"";
  const ip=/^[0-9a-f:.]{2,64}$/i.test(raw)?raw.toLowerCase():"unknown";
  const k=kind+":"+ip,n=buckets.get(k)||0,g=totals.get(kind)||0;
  if(n>=perIp||g>=global||(!buckets.has(k)&&buckets.size>=1024))return false;
  buckets.set(k,n+1);totals.set(kind,g+1);return true;
 };
}
const limited=()=>new Response(JSON.stringify({status:"limit"}),{status:429,headers:{...H,"Content-Type":"application/json","Retry-After":"60"}});

export class ShareVault {
 constructor(state,env,readReference=fetchReference){this.storage=state.storage;this.env=env;this.readReference=readReference;this.core=new ShareCore(state.storage,{alarms:true});this.minute=-1;this.attempts=0;}
 allowPublic(now){const m=Math.floor(now/60000);if(m!==this.minute){this.minute=m;this.attempts=0;}return ++this.attempts<=30;}
 // A fallback is retained on cleanup failure; successful cleanup replaces it
 // with the earliest remaining expiry or cancels it. Works even with gate off.
 async alarm(){
  const now=Date.now(),retry=now+interval;
  await this.storage.transaction(async tx=>{const a=await tx.getAlarm();if(a===null||a<=now||a>retry)await tx.setAlarm(retry);});
  await this.core.cleanup(now);
 }
 async fetch(req){
  const u=new URL(req.url),expectedOrigin=origin(this.env);
  if(this.env.SHARE_ENABLED!=="true"||!modeOk(this.env)||u.origin!==expectedOrigin||u.search)return blocked();
  if(BRIDGE_PATHS.has(u.pathname)){
   if(!await bridgeAuthorized(req,this.env))return reply(403,{status:"forbidden"});
   try{
    const input=await readJson(req);
    if(u.pathname==="/api/bridge/revoke-file"){
     if(!exact(input,["owner","file_id"]))return bad();
     return result(await this.core.revokeFile({owner:input.owner,file_id:input.file_id,now:Date.now()}));
    }
    if(u.pathname==="/api/bridge/list"){
     if(!exact(input,["owner"]))return bad();
     return result(await this.core.listReferences({owner:input.owner,now:Date.now()}));
    }
    if(u.pathname==="/api/bridge/revoke"){
     if(!exact(input,["owner","id"])||typeof input.owner!=="string")return bad();
     return result(await this.core.revoke({owner:input.owner,id:input.id,now:Date.now()}));
    }
    if(u.pathname==="/api/bridge/rotate"){
     if(!(exact(input,["owner","id","slug"])||exact(input,["owner","id","slug","access"])&&accessOk(input.access))||typeof input.owner!=="string"||!slugOk(input.slug))return bad();
     const token=random(32),rotated=await this.core.rotate({owner:input.owner,id:input.id,slug:input.slug,access:input.access,hash:await hash(token),protectedHash:await hash(token.slice(0,32)),now:Date.now()});
     return rotated.status==="ready"?reply(200,{...rotated,...issuedLink(expectedOrigin,rotated.item,token)}):result(rotated);
    }
    if(!(exact(input,["id","filename","slug","days","reference","sha","size"])||exact(input,["id","filename","slug","days","reference","sha","size","access"])&&accessOk(input.access)))return bad();
    const token=random(32),created=await this.core.createReference({...input,hash:await hash(input.access==="protected"?token.slice(0,32):token),now:Date.now()});
    return created.status==="ready"?reply(201,{...created,...issuedLink(expectedOrigin,created.item,token)}):result(created);
   }catch{return unavailable();}
  }
  // Internal routes are never forwarded from the public entrypoint.
  if(u.pathname==="/__session/start"&&req.method==="POST"){
   if(!credentialOk(this.env))return authConfigError(this.env);
   let input;try{input=await readJson(req);}catch{return bad();}
   if(!exact(input,["valid","tag"])||typeof input.valid!=="boolean")return bad();
   const now=Date.now(),tag=await credentialTag(this.env),short=passwordMode(this.env),token=input.valid?newSession():null;
   if(!equal(input.tag,tag))return reply(403,{status:"forbidden"});
   const session=token?{hash:await digest(token),keyHash:tag,expires:now+ttl}:null;
   const outcome=await this.storage.transaction(async tx=>{
    if(short){
     let g=await tx.get("admin_login_guard");
     if(!g||g.keyHash!==tag||!Number.isSafeInteger(g.until)||g.until<=now||!Number.isInteger(g.failures))g={keyHash:tag,failures:0,until:now+900000};
     if(g.failures>=5)return {status:429,retry:Math.max(1,Math.ceil((g.until-now)/1000))};
     if(!input.valid){g.failures++;if(g.failures===5)g.until=now+900000;await tx.put("admin_login_guard",g);return g.failures===5?{status:429,retry:900}:{status:403};}
     await tx.delete("admin_login_guard");
    }else if(!input.valid)return {status:403};
    await tx.put("admin_session",session);await syncCleanupAlarm(tx,await tx.get("state"),now);return {status:200};
   });
   if(outcome.status===429)return new Response(JSON.stringify({status:"limit"}),{status:429,headers:{...H,"Content-Type":"application/json","Retry-After":String(outcome.retry)}});
   if(outcome.status!==200)return reply(403,{status:"forbidden"});
   return Response.json({status:"ok"},{headers:{...H,"Set-Cookie":cookie(token)}});
  }
  if(u.pathname==="/__session/check"&&req.method==="GET")return new Response(null,{status:await verifyOperator(req,this.env,this.storage)?204:403,headers:H});
  const r=route(req,this.env);if(r.error)return r.error;const {path,expected}=r,now=Date.now();
  if(path==="/admin/share/api/login")return unavailable();
  if(!publicRoute(path)&&!credentialOk(this.env))return authConfigError(this.env);
  if(!publicRoute(path)&&!await verifyOperator(req,this.env,this.storage,now))return reply(403,{status:"forbidden"});
  if(publicRoute(path)&&!this.allowPublic(now))return reply(429,{status:"unavailable"});
  let input;
  try{
   if(path==="/admin/share/api/create"){
    if(this.env.SHARE_REFERENCE_ONLY==="true")return reply(403,{status:"forbidden"});
    if(req.headers.get("Content-Type")!=="application/pdf"||req.headers.get("X-Own-Document")!=="true")return bad();
    const filename=req.headers.get("X-Filename"),slug=req.headers.get("X-Document-Slug"),days=req.headers.get("X-Expiry-Days");
    if(!filename||filename.length>120||!slugOk(slug)||!POLICY.days.map(String).includes(days))return bad();
    input={filename,slug,days:Number(days),own:true,bytes:await readBounded(req,POLICY.maxBytes)};
   }else input=await readJson(req);
  }catch{return bad();}
  try{
   if(path==="/admin/share/api/create"){
    // Verify synthetic bytes before storing; successful core writes schedule expiry atomically.
    if(this.env.SHARE_MODE==="synthetic"){
     const expectedHash=fixtureHashes.get(input.bytes.length);
     if(!expectedHash||hex(new Uint8Array(await crypto.subtle.digest("SHA-256",input.bytes)))!==expectedHash)return bad();
    }
    const token=random(32),id=random(16),created=await this.core.create({...input,id,hash:await hash(token),now});
    return created.status==="ready"?reply(201,{...created,link:link(expected,input.slug,token)}):result(created);
   }
   if(path==="/admin/share/api/logout"){
    if(!exact(input,[]))return bad();
    const removed=await this.storage.transaction(async tx=>{if(!await verifyOperator(req,this.env,tx,Date.now()))return false;await tx.delete("admin_session");await syncCleanupAlarm(tx,await tx.get("state"),Date.now());return true;});
    if(!removed)return reply(403,{status:"forbidden"});return Response.json({status:"ok"},{headers:{...H,"Set-Cookie":cookie("",true)}});
   }
   if(path==="/admin/share/api/list"){if(!exact(input,[]))return bad();const data=await this.core.list(now);return result(this.env.SHARE_REFERENCE_ONLY==="true"?{...data,referenceOnly:true}:data);}
   if(path==="/admin/share/api/revoke"){if(!exact(input,["id"]))return bad();return result(await this.core.revoke({id:input.id,now}));}
   if(path==="/admin/share/api/rotate"){
    if(!exact(input,["id","slug"])||!slugOk(input.slug))return bad();
    const token=random(32),rotated=await this.core.rotate({id:input.id,slug:input.slug,hash:await hash(token),protectedHash:await hash(token.slice(0,32)),now});
    return rotated.status==="ready"?reply(200,{...rotated,...issuedLink(expected,rotated.item,token)}):result(rotated);
   }
   if(path==="/api/clean-info"){if(!cleanInput(path,input))return unavailable();return result(await this.core.cleanInfo({slug:input.slug,now}));}
   const cleanLink=path==="/api/clean-redeem";
   if(cleanLink?!cleanInput(path,input):!exact(input,["token","slug"])||!tokenOk(input.token)||!slugOk(input.slug))return unavailable();
   const d=await this.core.redeem({hash:cleanLink?(input.code===null?null:await hash(input.code)):await hash(input.token),slug:input.slug,now,cleanLink});
   if(d.status!=="ready")return unavailable();
   let bytes=d.bytes;
   if(d.reference){
    if(!tokenOk(this.env.SHARE_BRIDGE_KEY))return unavailable();
    bytes=await this.readReference(d.reference,this.env);
    if(!pdfShape(bytes)||bytes.length!==d.size||hex(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)))!==d.sha)return unavailable();
   }
   return new Response(bytes,{status:200,headers:{...H,"Content-Type":"application/pdf","Content-Disposition":'attachment; filename="'+d.filename+'"' }});
  }catch{return reply(503,{status:"unavailable"});}
 }
}

// Static assets are restricted to an explicit allowlist, never repository root.
const staticPaths=new Map([["/ui/client.mjs","text/javascript; charset=utf-8"],["/ui/admin/share.mjs","text/javascript; charset=utf-8"],["/ui/admin/login.mjs","text/javascript; charset=utf-8"],["/ui/admin/slug-policy.mjs","text/javascript; charset=utf-8"],["/ui/download/header.js","text/javascript; charset=utf-8"],["/ui/download/download.mjs","text/javascript; charset=utf-8"],["/theme/theme.css","text/css; charset=utf-8"],["/theme/theme.js","text/javascript; charset=utf-8"],["/assets/download/portrait-editorial.webp","image/webp"]]);
async function page(req,env,guard){
 const u=new URL(req.url),expected=origin(env);
 if(env.SHARE_ENABLED!=="true"||!modeOk(env)||!expected)return blocked();
 if(u.origin!==expected)return unavailable();
 let path=u.pathname,type=staticPaths.get(path);
 if(path==="/"&&!u.search)return new Response(null,{status:302,headers:{...H,Location:"/admin/share/"}});
 if(path==="/admin/share"&&!u.search)return new Response(null,{status:308,headers:{...H,Location:"/admin/share/"}});
 if(path==="/admin/share/"){
  if(u.search)return unavailable();
  let authorized=false;
  if(credentialOk(env)&&readCookie(req)){
   if(!guard(req,"admin"))return limited();
   const check=await vault(env).fetch(new Request(expected+"/__session/check",{headers:{Cookie:req.headers.get("Cookie")||""}}));authorized=check.status===204;
  }
  path=authorized?"/ui/admin/index.html":"/ui/admin/login.html";type="text/html; charset=utf-8";
 }else if((/^\/descargar\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path)&&path.slice(11).length<=64||publicPath(path))&&!u.search){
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
export function createWorker(guard=createEdgeGuard()){return {async fetch(req,env){
 if(req.method==="GET")return page(req,env,guard);
 const url=new URL(req.url);
 if(BRIDGE_PATHS.has(url.pathname)){
  if(url.origin!==origin(env)||url.search||!await bridgeAuthorized(req,env))return reply(403,{status:"forbidden"});
  if(!guard(req,"admin"))return limited();
  try{return await vault(env).fetch(req);}catch{return unavailable();}
 }
 const r=route(req,env);if(r.error)return r.error;
 // Legacy key guesses stay at edge; short-password attempts share a durable global lock.
 if(r.path==="/admin/share/api/login"){
  if(!guard(req,"login"))return limited();
  if(!credentialOk(env))return authConfigError(env);
  let input;try{input=await readJson(req);}catch{return bad();}
  if(!exact(input,["key"])||(passwordMode(env)&&!passwordOk(input.key)))return reply(403,{status:"forbidden"});
  const valid=await validKey(input.key,env);
  if(!passwordMode(env)&&!valid)return reply(403,{status:"forbidden"});
  try{return await vault(env).fetch(new Request(r.expected+"/__session/start",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({valid,tag:await credentialTag(env)})}));}catch{return reply(503,{status:"unavailable"});}
 }
 if(publicRoute(r.path)){
  if(!guard(req,"redeem"))return limited();
  let input;try{input=await readJson(req);}catch{return bad();}
  if(r.path==="/api/redeem"?(!exact(input,["token","slug"])||!tokenOk(input.token)||!slugOk(input.slug)):!cleanInput(r.path,input))return unavailable();
  // Rebuild only the validated, bounded payload; do not forward recipient cookies.
  return vault(env).fetch(new Request(r.expected+r.path,{method:"POST",headers:{Origin:r.expected,"Content-Type":"application/json"},body:JSON.stringify(input)}));
 }
 if(!readCookie(req))return reply(403,{status:"forbidden"});
 if(!guard(req,"admin"))return limited();
 if(!credentialOk(env))return authConfigError(env);
 if(r.path==="/admin/share/api/create"){
  const len=req.headers.get("Content-Length");
  if(len!==null&&(!/^\d+$/.test(len)||Number(len)>POLICY.maxBytes))return bad();
 }
 try{return await vault(env).fetch(req);}catch{return reply(503,{status:"unavailable"});}

}};}
export default createWorker();
