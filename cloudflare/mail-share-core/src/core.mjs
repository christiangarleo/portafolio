function buildCore(){
 const MiB=1048576,DAY=86400000;
 const POLICY=Object.freeze({maxBytes:5*MiB,chunkBytes:65536,maxActive:20,maxIssues:20,maxDownloads:10,maxDailyRequests:100,maxDailyBytes:250*MiB,dayMs:DAY,days:Object.freeze([0,1,3,7,15,30])});
 const idOk=v=>typeof v==="string"&&/^[0-9a-f]{32}$/.test(v);
 const hashOk=v=>typeof v==="string"&&/^[0-9a-f]{64}$/.test(v);
 const slugOk=v=>typeof v==="string"&&v.length<=64&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v);
 const modes=["private","public","protected"],modeOf=m=>m.access||"private";
 const reserved=new Set(["admin","api","ui","theme","assets","descargar","robots","favicon","cdn-cgi"]);
 const cleanSlug=s=>slugOk(s)&&!reserved.has(s);
 const fileOk=v=>typeof v==="string"&&v.length<=120&&/^[A-Za-z0-9][A-Za-z0-9 ._-]*\.pdf$/i.test(v)&&!v.includes("..");
 const validTime=v=>Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000-30*DAY;
 // null is an explicit no-expiry marker; never coerce it to epoch zero.
 const active=(m,now)=>m.expires===null||(Number.isSafeInteger(m.expires)&&m.expires>now);
 const fail=status=>({status});
 const split=bytes=>{const a=[];for(let i=0;i<bytes.length;i+=POLICY.chunkBytes)a.push(bytes.slice(i,i+POLICY.chunkBytes));return a;};
 function pdfShape(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.length<16||bytes.length>POLICY.maxBytes)return false;
  const ascii=(start,end)=>String.fromCharCode(...bytes.subarray(start,end));
  return /^%PDF-[12]\.[0-9](?:\r|\n)/.test(ascii(0,10))&&/%%EOF[\t\r\n ]*$/.test(ascii(Math.max(0,bytes.length-1024),bytes.length));
 }
 function assemble(parts,size){
  if(!Number.isSafeInteger(size)||size<16||size>POLICY.maxBytes||parts.length!==Math.ceil(size/POLICY.chunkBytes))throw Error("invalid stored metadata");
  const out=new Uint8Array(size);let offset=0;
  for(const part of parts){if(!(part instanceof Uint8Array)||part.length!==Math.min(POLICY.chunkBytes,size-offset))throw Error("invalid stored chunk");out.set(part,offset);offset+=part.length;}
  return out;
 }
 const uuid=v=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
 // Only references created through the authenticated server bridge can carry an owner.
 // Decode the already-stored envelope for scoping; cryptographic authorization of the
 // source remains exclusively with Supabase share_read. Never return the envelope.
 const referenceIdentity=m=>{
  try{
   if(!m.reference||typeof m.reference!=="string"||!m.reference.includes(".")||m.count!==0)return null;
   const [body,signature]=m.reference.split(".");
   if(!hashOk(signature))return null;
   const p=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Uint8Array.from(atob(body.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0))));
   if(p.v!==1||p.scope!=="cga-share-read"||p.id!==m.id||p.sha!==m.sha||p.size!==m.size||!uuid(p.owner)||!uuid(p.file))return null;
   return {owner:p.owner,file_id:p.file,exp:p.exp};
  }catch{return null;}
 };
 const eligibleUnlimited=(m,access=modeOf(m))=>Boolean(referenceIdentity(m))&&(m.expires===null||access!=="private");
 const unlimited=m=>eligibleUnlimited(m)&&(m.unlimited===true||modeOf(m)!=="private"&&m.requests<POLICY.maxDownloads);
 const usable=m=>Number.isSafeInteger(m.requests)&&m.requests>=0&&m.requests<Number.MAX_SAFE_INTEGER&&(unlimited(m)||m.requests<POLICY.maxDownloads);
 const owned=(m,owner)=>owner===undefined||referenceIdentity(m)?.owner===owner;
 const key=(id,i)=>"pdf:"+id+":"+i;
 const fresh=()=>({items:[],issues:[],bytes:[]});
 const view=m=>{const {id,filename,slug,size,expires,requests,access}=m;return {id,filename,slug,size,expires,requests,...(access&&access!=="private"?{access}:{}),...(unlimited(m)?{downloadLimit:null}:{})};};
 const quota=(s,now)=>({active:s.items.length,maxActive:POLICY.maxActive,issued:s.issues.length,maxIssues:POLICY.maxIssues,nextIssueAt:s.issues.length>=POLICY.maxIssues?Math.min(...s.issues)+DAY:null});
 async function clean(tx,state,now){
  state.issues=state.issues.filter(t=>t>now-DAY);
  state.bytes=state.bytes.filter(e=>e.at>now-DAY);
  for(const m of state.items.filter(m=>!active(m,now))){for(let i=0;i<m.count;i++)await tx.delete(key(m.id,i));}
  state.items=state.items.filter(m=>active(m,now));
 }
 // Schedule only when a document or administrative session needs expiry cleanup.
 // Called inside the same storage transaction as the corresponding mutation.
 async function syncCleanupAlarm(tx,state,now){
  const session=await tx.get("admin_session");
  let next=Infinity;
  for(const item of state?.items||[])if(item.expires!==null)next=Math.min(next,item.expires);
  if(session){
   if(!Number.isSafeInteger(session.expires)||session.expires<=now)await tx.delete("admin_session");
   else next=Math.min(next,session.expires);
  }
  const current=await tx.getAlarm();
  if(next===Infinity){if(current!==null)await tx.deleteAlarm();}
  else {const due=Math.max(now+1,next);if(current!==due)await tx.setAlarm(due);}
 }
 class ShareCore {
  constructor(storage,{alarms=false}={}){this.storage=storage;this.alarms=alarms;}
  async save(tx,state,now){await tx.put("state",state);if(this.alarms)await syncCleanupAlarm(tx,state,now);}
  // All admin operations require trusted, server-side authorization BEFORE invoking this core.
  async create({id,hash,filename,slug,days,own,bytes,now}){
   if(!validTime(now)||!idOk(id)||!hashOk(hash)||!fileOk(filename)||!slugOk(slug)||!POLICY.days.includes(days)||own!==true||!pdfShape(bytes))return fail("invalid");
   const parts=split(bytes);
   return this.storage.transaction(async tx=>{
    const s=await tx.get("state")||fresh();await clean(tx,s,now);
    if(s.items.length>=POLICY.maxActive||s.issues.length>=POLICY.maxIssues){await this.save(tx,s,now);return fail("limit");}
    if(s.items.some(m=>m.id===id||m.hash===hash||m.slug===slug)){await this.save(tx,s,now);return fail("conflict");}
    const m={id,hash,filename,slug,size:bytes.length,count:parts.length,expires:days===0?null:now+days*DAY,requests:0};
    for(let i=0;i<parts.length;i++)await tx.put(key(id,i),parts[i]);
    s.items.push(m);s.issues.push(now);await this.save(tx,s,now);return {status:"ready",item:view(m)};
   });
  }
  // Reference-only grants share the exact same quota, lifetime and revocation state.
  async createReference({id,hash,filename,slug,days,reference,sha,size,now,access="private"}){
   if(!modes.includes(access)||(access!=="private"&&!cleanSlug(slug))||!validTime(now)||!idOk(id)||!hashOk(hash)||!fileOk(filename)||!slugOk(slug)||!POLICY.days.includes(days)||!hashOk(sha)||!Number.isSafeInteger(size)||size<16||size>POLICY.maxBytes||typeof reference!=="string"||reference.length>700||!/^[A-Za-z0-9_-]+\.[a-f0-9]{64}$/.test(reference))return fail("invalid");
   return this.storage.transaction(async tx=>{
    const s=await tx.get("state")||fresh();await clean(tx,s,now);
    if(s.items.length>=POLICY.maxActive||s.issues.length>=POLICY.maxIssues){await this.save(tx,s,now);return fail("limit");}
    if(s.items.some(m=>m.id===id||m.hash===hash||m.slug===slug)){await this.save(tx,s,now);return fail("conflict");}
    const ref=referenceIdentity({id,reference,sha,size,count:0}),requested=days===0?null:now+days*DAY;
    if(access!=="private"&&!ref){await this.save(tx,s,now);return fail("invalid");}
    const deadline=ref?.exp;
    if(deadline!==undefined&&deadline!==null&&(!validTime(deadline)||deadline<=now)){await this.save(tx,s,now);return fail("invalid");}
    const expires=deadline===undefined||deadline===null?requested:requested===null?deadline:Math.min(requested,deadline);
    const m={id,hash,filename,slug,size,count:0,reference,sha,expires,requests:0,...(access==="private"?{}:{access}),...(ref&&(expires===null||access!=="private")?{unlimited:true}:{})};
    s.items.push(m);s.issues.push(now);await this.save(tx,s,now);return {status:"ready",item:view(m)};
   });
  }
  async list(now){
   if(!validTime(now))return fail("invalid");
   return this.storage.transaction(async tx=>{const s=await tx.get("state")||fresh();await clean(tx,s,now);await this.save(tx,s,now);return {status:"ok",items:s.items.map(view),quota:quota(s,now)};});
  }
  async listReferences({owner,now}){
   if(!uuid(owner)||!validTime(now))return fail("invalid");
   return this.storage.transaction(async tx=>{const s=await tx.get("state")||fresh();await clean(tx,s,now);await this.save(tx,s,now);return {status:"ok",items:s.items.flatMap(m=>{const ref=referenceIdentity(m);return ref?.owner===owner?[{...view(m),file_id:ref.file_id}]:[];}),quota:quota(s,now)};});
  }
  async revokeFile({owner,file_id,now}){
   if(!uuid(owner)||!uuid(file_id)||!validTime(now))return fail("invalid");
   return this.storage.transaction(async tx=>{
    const s=await tx.get("state")||fresh();await clean(tx,s,now);
    const matches=s.items.filter(m=>{const p=referenceIdentity(m);return p?.owner===owner&&p.file_id===file_id;});
    const ids=new Set(matches.map(m=>m.id));s.items=s.items.filter(m=>!ids.has(m.id));await this.save(tx,s,now);
    return {status:"revoked",count:matches.length};
   });
  }
  async cleanInfo({slug,now}){
   if(!cleanSlug(slug)||!validTime(now))return fail("unavailable");
   return this.storage.transaction(async tx=>{const s=await tx.get("state")||fresh(),m=s.items.find(m=>m.slug===slug&&modeOf(m)!=="private"&&active(m,now)&&usable(m));return m?{status:"ok",access:modeOf(m)}:fail("unavailable");});
  }
  async redeem({hash,slug,now,cleanLink=false}){
   if(!validTime(now)||!slugOk(slug)||(cleanLink?(!cleanSlug(slug)||(hash!==null&&!hashOk(hash))):!hashOk(hash)))return fail("unavailable");
   return this.storage.transaction(async tx=>{
    const s=await tx.get("state")||fresh();const m=s.items.find(m=>m.slug===slug&&active(m,now)&&usable(m)&&(cleanLink?(modeOf(m)==="public"&&hash===null||modeOf(m)==="protected"&&m.hash===hash):modeOf(m)==="private"&&m.hash===hash));
    // Do not write or scan chunks on invalid/public unauthenticated guesses.
    if(!m)return fail("unavailable");
    const recent=s.bytes.filter(e=>e.at>now-DAY);
    if(recent.length>=POLICY.maxDailyRequests||recent.reduce((sum,e)=>sum+e.size,0)+m.size>POLICY.maxDailyBytes)return fail("unavailable");
    if(m.reference){
     // Reserve BEFORE external retrieval. Failed retrieval consumes the reservation conservatively.
     if(unlimited(m))m.unlimited=true;
     m.requests++;s.bytes=recent.concat({at:now,size:m.size});await tx.put("state",s);
     return {status:"ready",reference:m.reference,sha:m.sha,size:m.size,filename:m.filename};
    }
    const parts=[];for(let i=0;i<m.count;i++)parts.push(await tx.get(key(m.id,i)));
    const bytes=assemble(parts,m.size);m.requests++;s.bytes=recent.concat({at:now,size:m.size});await tx.put("state",s);
    return {status:"ready",bytes,filename:m.filename};
   });
  }
  async revoke({id,now,owner}){
   if(!idOk(id)||!validTime(now)||(owner!==undefined&&!uuid(owner)))return fail("invalid");
   return this.storage.transaction(async tx=>{const s=await tx.get("state")||fresh();await clean(tx,s,now);const m=s.items.find(m=>m.id===id&&owned(m,owner));if(!m){await this.save(tx,s,now);return fail("unavailable");}
    for(let i=0;i<m.count;i++)await tx.delete(key(id,i));s.items=s.items.filter(x=>x.id!==id);await this.save(tx,s,now);return fail("revoked");});
  }
  async rotate({id,hash,slug,now,owner,access,protectedHash}){
   if(!idOk(id)||!hashOk(hash)||!slugOk(slug)||!validTime(now)||(owner!==undefined&&!uuid(owner))||(access!==undefined&&!modes.includes(access))||(protectedHash!==undefined&&!hashOk(protectedHash)))return fail("invalid");
   return this.storage.transaction(async tx=>{const s=await tx.get("state")||fresh();await clean(tx,s,now);const m=s.items.find(x=>x.id===id&&owned(x,owner)&&(usable(x)||(access!==undefined&&owner!==undefined&&eligibleUnlimited(x,access))));if(!m||s.items.some(x=>x.hash===hash)){await this.save(tx,s,now);return fail("unavailable");}
    if(s.items.some(x=>x.id!==id&&x.slug===slug)){await this.save(tx,s,now);return fail("conflict");}
    const next=access??modeOf(m);if(next!=="private"&&(!cleanSlug(slug)||!referenceIdentity(m))){await this.save(tx,s,now);return fail("invalid");}
    const renewal=owner!==undefined&&access!==undefined&&eligibleUnlimited(m,next)&&!unlimited(m)&&m.requests>=POLICY.maxDownloads;
    if(modeOf(m)==="public"&&next==="public"&&slug===m.slug&&!renewal){await this.save(tx,s,now);return fail("conflict");}
    const nextHash=next==="protected"?protectedHash:hash;if(!hashOk(nextHash)||s.items.some(x=>x.hash===nextHash)){await this.save(tx,s,now);return fail("unavailable");}
    if(next==="private"&&m.expires!==null&&m.requests>=POLICY.maxDownloads){await this.save(tx,s,now);return fail("conflict");}
    if(access!==undefined&&owner!==undefined){if(eligibleUnlimited(m,next))m.unlimited=true;else delete m.unlimited;}
    m.hash=nextHash;m.slug=slug;if(next==="private")delete m.access;else m.access=next;await this.save(tx,s,now);return {status:"ready",item:view(m)};});
  }
  async cleanup(now){return this.list(now);}
 }
 return {POLICY,pdfShape,ShareCore,syncCleanupAlarm};
}
export const {POLICY,pdfShape,ShareCore,syncCleanupAlarm}=buildCore();
