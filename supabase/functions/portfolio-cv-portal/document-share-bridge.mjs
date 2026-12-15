// Candidate only. Secrets reside in provider runtimes, never in the browser or repository.
const MAX=5*1048576,DAY=86400000,ORIGIN="https://compartir.christianarleo.com",ISSUE=ORIGIN+"/api/bridge/create";
const enc=new TextEncoder(),dec=new TextDecoder("utf-8",{fatal:true});
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
const unhex=value=>Uint8Array.from(value.match(/../g),x=>parseInt(x,16));
const shaOk=value=>typeof value==="string"&&/^[a-f0-9]{64}$/.test(value);
const uuid=value=>typeof value==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const idOk=value=>typeof value==="string"&&/^[a-f0-9]{32}$/.test(value);
const slugOk=value=>typeof value==="string"&&value.length<=64&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
const sizeOk=value=>Number.isSafeInteger(value)&&value>=16&&value<=MAX;
const accessOk=value=>["private","public","protected"].includes(value);
const reserved=new Set(["admin","api","ui","theme","assets","descargar","robots","favicon","cdn-cgi"]);
const accessSlugOk=(slug,access)=>slugOk(slug)&&(access==="private"||!reserved.has(slug));
const daysOk=value=>[0,1,3,7,15,30].includes(value);
const exact=(value,keys)=>value&&typeof value==="object"&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
const b64=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const unb64=value=>Uint8Array.from(atob(value.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
const digest=async bytes=>hex(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)));
const keyFor=key=>crypto.subtle.importKey("raw",unhex(key),{name:"HMAC",hash:"SHA-256"},false,["sign","verify"]);
// Only unscanned, owner-authorized CV catalog PDFs qualify. Never treat an infected/error result as exempt.
const ownCVWithoutScan=row=>row&&["general","personalizado"].includes(row.library_kind)&&row.mime==="application/pdf"&&row.scan_status==="pending"&&row.scan_sha==null;
const available=(row,owner,id,existing=false,now=Date.now())=>row&&row.user_id===owner&&row.id===id&&row.mime==="application/pdf"&&sizeOk(row.size)&&shaOk(row.sha)&&((row.scan_status==="clean"&&row.scan_sha===row.sha)||ownCVWithoutScan(row))&&(row.library_expires_at==null||Date.parse(row.library_expires_at)>now)&&(existing||(["general","personalizado","otro"].includes(row.library_kind)&&!row.library_archived));
function safeFilename(name){
 const value=String(name||"").normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/\.pdf$/i,"").replace(/[^A-Za-z0-9 _.-]/g,"-").replace(/\.{2,}/g,".").replace(/^[^A-Za-z0-9]+/,"").slice(0,116);
 return (value||"documento")+".pdf";
}
export function createShareBridge({db,bridgeKey,referenceKey,fetcher=fetch,clock=Date.now}){
 const ready=()=>shaOk(bridgeKey)&&shaOk(referenceKey)&&bridgeKey!==referenceKey;
 const unavailable=()=>({status:503,body:{error:"CGA Share no disponible"}});
 const denied=()=>({status:403,body:{error:"Acceso no disponible"}});
 const file=async(id,owner)=>{
  const r=await db.from("portfolio_crm_files").select("id,user_id,name,mime,size,sha,scan_sha,scan_status,library_kind,library_archived,library_expires_at").eq("id",id).eq("user_id",owner).maybeSingle();
  return r.error?null:r.data;
 };
 async function verifiedBytes(row){
  const obj=await db.storage.from("cga-mail-files").download(row.user_id+"/"+row.id);
  if(obj.error||!obj.data||obj.data.size!==row.size)return null;
  const bytes=new Uint8Array(await obj.data.arrayBuffer());
  if(bytes.length!==row.size||await digest(bytes)!==row.sha)return null;
  // Validate a PDF signature, not a malware verdict. No bytes are sent to a scanner.
  if(ownCVWithoutScan(row)&&!(bytes[0]===37&&bytes[1]===80&&bytes[2]===68&&bytes[3]===70&&bytes[4]===45))return null;
  return bytes;
 }
 async function sign(payload){const p=b64(enc.encode(JSON.stringify(payload)));return p+"."+hex(new Uint8Array(await crypto.subtle.sign("HMAC",await keyFor(referenceKey),enc.encode(p))));}
 async function verify(reference){
  if(typeof reference!=="string"||reference.length>700||!/^[A-Za-z0-9_-]+\.[a-f0-9]{64}$/.test(reference))return null;
  const [payload,signature]=reference.split(".");
  if(!await crypto.subtle.verify("HMAC",await keyFor(referenceKey),unhex(signature),enc.encode(payload)))return null;
  const p=JSON.parse(dec.decode(unb64(payload)));
  if(!exact(p,["v","scope","id","file","owner","sha","size","exp"])||p.v!==1||p.scope!=="cga-share-read"||!idOk(p.id)||!uuid(p.file)||!uuid(p.owner)||!shaOk(p.sha)||!sizeOk(p.size)||(p.exp!==null&&(!Number.isSafeInteger(p.exp)||p.exp<=clock())))return null;
  return p;
 }
 async function approvedAdmin(req){
    const auth=req.headers.get("Authorization")||"";
    if(!auth.startsWith("Bearer ")||auth.length>8192)return null;
    const {data,error}=await db.auth.getUser(auth.slice(7)),u=data?.user;
    if(error||!uuid(u?.id)||typeof u.email!=="string")return null;
    const admin=await db.from("portfolio_cv_admins").select("user_id,approved_email").eq("user_id",u.id).maybeSingle();
    if(admin.error||admin.data?.user_id!==u.id||String(admin.data.approved_email).toLowerCase()!==u.email.toLowerCase())return null;
    return u;
 }
 const validItem=item=>(exact(item,["id","filename","slug","size","expires","requests","file_id",...(Object.hasOwn(item,"access")?["access"]:[]),...(Object.hasOwn(item,"downloadLimit")?["downloadLimit"]:[])])&&(item.access===undefined||accessOk(item.access))&&(!Object.hasOwn(item,"downloadLimit")||item.downloadLimit===null&&(item.expires===null||["public","protected"].includes(item.access))))&&idOk(item.id)&&uuid(item.file_id)&&typeof item.filename==="string"&&item.filename.length<=120&&slugOk(item.slug)&&sizeOk(item.size)&&(item.expires===null||Number.isSafeInteger(item.expires))&&Number.isSafeInteger(item.requests)&&item.requests>=0&&(item.downloadLimit===null||item.requests<=10);
 function linkResult(body,slug,expectedId,expectedAccess){
  const access=body.item?.access??"private",url=new URL(body.link);
  if(body.status!=="ready"||body.item?.id!==expectedId||!accessOk(access)||(expectedAccess&&access!==expectedAccess)||url.origin!==ORIGIN||url.search||url.username||url.password)return unavailable();
  if(access==="private"){
   if(url.pathname!=="/descargar/"+slug||!/^#t=[a-f0-9]{64}$/.test(url.hash)||body.code!==undefined)return unavailable();
  }else if(url.pathname!=="/"+slug||url.hash||!accessSlugOk(slug,access)|| (access==="protected"?!/^[a-f0-9]{32}$/.test(body.code||""):body.code!==undefined))return unavailable();
  return {status:200,body:{status:"ready",link:url.href,...(access==="private"?{}:{access}),...(access==="protected"?{code:body.code}:{})}};
 }
 async function manage(req,input){
  const action=input.action;
  if(action==="share_list"?!exact(input,["action"]):action==="share_rotate"?(!(exact(input,["action","id","slug"])||exact(input,["action","id","slug","access"])&&accessOk(input.access))||!idOk(input.id)||!accessSlugOk(input.slug,input.access??"private")):(!exact(input,["action","id"])||!idOk(input.id)))return {status:400,body:{error:"Operación de enlace inválida"}};
  const u=await approvedAdmin(req);if(!u)return denied();
  const payload=action==="share_list"?{owner:u.id}:action==="share_rotate"?{owner:u.id,id:input.id,slug:input.slug,...(input.access?{access:input.access}:{})}:{owner:u.id,id:input.id};
  const route=action==="share_list"?"list":action==="share_rotate"?"rotate":"revoke";
  const response=await fetcher(ORIGIN+"/api/bridge/"+route,{method:"POST",headers:{"Content-Type":"application/json","X-CGA-Bridge-Key":bridgeKey},body:JSON.stringify(payload),redirect:"error",signal:AbortSignal.timeout(15000)});
  if(response.status===404)return {status:404,body:{error:"Enlace no disponible"}};
  if(response.status===409)return {status:409,body:{error:"El nombre del enlace ya está ocupado"}};
    if(response.status===429)return {status:429,body:{error:"Límite operativo de CGA Share alcanzado"}};
  if(response.status!==200)return unavailable();
  const body=await response.json();
  if(action==="share_list"){
   if(body.status!=="ok"||!Array.isArray(body.items)||body.items.length>20||!body.items.every(validItem))return unavailable();
   const q=body.quota;
   if(!q||!Number.isInteger(q.active)||q.active<0||q.active>q.maxActive||![5,20].includes(q.maxActive)||!Number.isInteger(q.issued)||q.issued<0||q.issued>q.maxIssues||![5,20].includes(q.maxIssues)||(q.nextIssueAt!==null&&!Number.isSafeInteger(q.nextIssueAt)))return unavailable();
   return {status:200,body:{status:"ok",items:body.items,quota:{active:q.active,maxActive:q.maxActive,issued:q.issued,maxIssues:q.maxIssues,nextIssueAt:q.nextIssueAt}}};
  }
  if(action==="share_revoke")return body.status==="revoked"?{status:200,body:{status:"revoked"}}:unavailable();
  return linkResult(body,input.slug,input.id,input.access);
 }
 return async function handle(req,input){
  try{
   if(!ready())return unavailable();
   if(["share_list","share_rotate","share_revoke"].includes(input.action))return await manage(req,input);
   if(input.action==="share_issue"){
    if(!(exact(input,["action","file_id","slug","days"])||exact(input,["action","file_id","slug","days","access"])&&accessOk(input.access))||!uuid(input.file_id)||!accessSlugOk(input.slug,input.access??"private")||!daysOk(input.days))return {status:400,body:{error:"Documento o vigencia inválidos"}};
    const u=await approvedAdmin(req);if(!u)return denied();
    const row=await file(input.file_id,u.id);
    if(!available(row,u.id,input.file_id,false,clock()))return denied();
    if(ownCVWithoutScan(row)&&!await verifiedBytes(row))return {status:409,body:{error:"El PDF propio no está disponible o no coincide con su registro"}};
    const id=hex(crypto.getRandomValues(new Uint8Array(16))),now=clock(),deadline=row.library_expires_at==null?null:Date.parse(row.library_expires_at);
    const requested=input.days===0?null:now+input.days*DAY;
    if(deadline!==null&&(!Number.isSafeInteger(deadline)||deadline<=now||requested!==null&&requested>deadline))return {status:400,body:{error:"La vigencia del enlace no puede superar la del archivo temporal"}};
    const exp=requested===null?deadline:requested;
    const reference=await sign({v:1,scope:"cga-share-read",id,file:row.id,owner:u.id,sha:row.sha,size:row.size,exp});
    const response=await fetcher(ISSUE,{method:"POST",headers:{"Content-Type":"application/json","X-CGA-Bridge-Key":bridgeKey},body:JSON.stringify({id,filename:safeFilename(row.name),slug:input.slug,days:input.days,reference,sha:row.sha,size:row.size,...(input.access?{access:input.access}:{})}),redirect:"error",signal:AbortSignal.timeout(15000)});
    if(response.status===409)return {status:409,body:{error:"El nombre del enlace ya está ocupado"}};
    if(response.status===429)return {status:429,body:{error:"Límite operativo de CGA Share alcanzado"}};
    if(!response.ok)return unavailable();
    return linkResult(await response.json(),input.slug,id,input.access??"private");
   }
   if(input.action==="share_read"){
    const provided=req.headers.get("X-CGA-Bridge-Key");
    if(req.headers.has("Origin")||!shaOk(provided)||!exact(input,["action","reference"]))return denied();
    // Constant-time verification using a fixed-length HMAC comparison.
    const key=await keyFor(bridgeKey),challenge=enc.encode("cga-share-bridge-v1");
    const proof=await crypto.subtle.sign("HMAC",await keyFor(provided),challenge);
    if(!await crypto.subtle.verify("HMAC",key,proof,challenge))return denied();
    const p=await verify(input.reference);if(!p)return denied();
    const row=await file(p.file,p.owner);
    if(!available(row,p.owner,p.file,true,clock())||row.sha!==p.sha||row.size!==p.size)return denied();
    const bytes=await verifiedBytes(row);
    if(!bytes)return denied();
    return {status:200,bytes};
   }
   return denied();
  }catch{return unavailable();}
 };
}
