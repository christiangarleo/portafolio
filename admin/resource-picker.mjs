// Read-only presentation helpers. Never merge or delete stored resources.
export const resourceName=r=>String(r.library_title||r.name||"Documento");
export const resourceKey=r=>r.sha&&r.scan_sha===r.sha?r.mime+":"+r.sha:r.id;
export function visibleResources(rows,{view="library",query="",type="",sort="recent"}={}){
 const q=query.normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase();
 const norm=v=>String(v||"").normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase();
 const found=rows.filter(r=>!r.library_archived&&r.library_expires_at==null&&
  (view==="library"?Boolean(r.library_kind):view==="other"?!r.library_kind:true)&&
  (!type||(type==="image"?r.mime?.startsWith("image/"):r.mime===type))&&
  [r.name,r.library_title,r.mime].some(v=>norm(v).includes(q)));
 found.sort((a,b)=>sort==="name"?resourceName(a).localeCompare(resourceName(b),"es"):sort==="size"?(b.size||0)-(a.size||0):String(b.created_at||"").localeCompare(String(a.created_at||"")));
 const seen=new Set();return found.filter(r=>{const k=resourceKey(r);if(seen.has(k))return false;seen.add(k);return true;});
}
export function reusablePublicLink(grant,now=Date.now()){
 // Do not infer protected codes or private tokens from slugs. Expired or exhausted grants are excluded.
 if(grant?.access!=="public"||typeof grant.slug!=="string"||grant.slug.length>64||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(grant.slug)||["admin","api","ui","theme","assets","descargar","robots","favicon","cdn-cgi"].includes(grant.slug))return null;
 if(grant.expires!==null&&(!Number.isFinite(Date.parse(grant.expires))||Date.parse(grant.expires)<=now))return null;
 if(grant.downloadLimit!==null&&(!Number.isSafeInteger(grant.requests)||grant.requests>=10))return null;
 return "https://compartir.christianarleo.com/"+grant.slug;
}
