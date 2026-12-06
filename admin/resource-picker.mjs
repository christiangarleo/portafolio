// Read-only presentation helpers. Never merge or delete stored resources.
export const resourceName=r=>String(r.library_title||r.name||"Documento");
export const resourceKey=r=>r.sha&&r.scan_sha===r.sha?r.mime+":"+r.sha:r.id;
const norm=v=>String(v||"").normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase();
const preferenceFor=(preferences,id)=>preferences instanceof Map?preferences.get(id)||{}:preferences?.[id]||{};
export function canPreviewPDF(row,now=Date.now(),maxBytes=5*1024*1024){
 const expiry=row?.library_expires_at==null?null:Date.parse(row.library_expires_at);
 return row?.mime==="application/pdf"&&row.scan_status==="clean"&&typeof row.sha==="string"&&row.sha.length>0&&row.scan_sha===row.sha&&Number.isSafeInteger(row.size)&&row.size>0&&row.size<=maxBytes&&!row.library_archived&&(expiry===null||Number.isFinite(expiry)&&expiry>now);
}
export function visibleResources(rows,{view="library",query="",type="",sort="recent",preferences={},tag="",now=Date.now()}={}){
 const q=norm(query),wantedTag=norm(tag),recentSince=now-30*86400000;
 const found=rows.filter(r=>{
  const pref=preferenceFor(preferences,r.id),used=Date.parse(pref.last_used_at||"");
  if(r.library_archived||r.library_expires_at!=null&&(!Number.isFinite(Date.parse(r.library_expires_at))||Date.parse(r.library_expires_at)<=now))return false;
  if(view==="library"&&!r.library_kind)return false;
  if(view==="other"&&r.library_kind)return false;
  if(view==="favorites"&&!pref.favorite)return false;
  if(view==="recent"&&(!Number.isFinite(used)||used<recentSince||used>now+5*60*1000))return false;
  if(type&&(type==="image"?!r.mime?.startsWith("image/"):r.mime!==type))return false;
  if(wantedTag&&!Array.isArray(pref.tags)||wantedTag&&!pref.tags.some(t=>norm(t)===wantedTag))return false;
  return [r.name,r.library_title,r.mime].some(v=>norm(v).includes(q));
 });
 found.sort((a,b)=>{
  if(sort==="name")return resourceName(a).localeCompare(resourceName(b),"es");
  if(sort==="size")return (b.size||0)-(a.size||0);
  const pa=preferenceFor(preferences,a.id),pb=preferenceFor(preferences,b.id);
  const ta=Date.parse(pa.last_used_at||a.created_at||"")||0,tb=Date.parse(pb.last_used_at||b.created_at||"")||0;
  return tb-ta;
 });
 const seen=new Set();return found.filter(r=>{const k=resourceKey(r);if(seen.has(k))return false;seen.add(k);return true;});
}
export function reusablePublicLink(grant,now=Date.now()){
 // Do not infer protected codes or private tokens from slugs. Expired or exhausted grants are excluded.
 if(grant?.access!=="public"||typeof grant.slug!=="string"||grant.slug.length>64||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(grant.slug)||["admin","api","ui","theme","assets","descargar","robots","favicon","cdn-cgi"].includes(grant.slug))return null;
 if(grant.expires!==null&&(!Number.isFinite(Date.parse(grant.expires))||Date.parse(grant.expires)<=now))return null;
 if(grant.downloadLimit!==null&&(!Number.isSafeInteger(grant.requests)||grant.requests>=10))return null;
 return "https://compartir.christianarleo.com/"+grant.slug;
}
