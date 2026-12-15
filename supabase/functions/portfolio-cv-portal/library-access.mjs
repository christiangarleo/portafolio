// SQL usage_eligible is the generated policy for persisted rows. The fallback supports local upload descriptors and legacy synthetic fixtures.
export function ownCVWithoutScan(row){
 return Boolean(row&&row.usage_eligible!==false&&["general","personalizado"].includes(row.library_kind)&&row.mime==="application/pdf"&&row.scan_status==="pending"&&row.scan_sha==null&&/^[a-f0-9]{64}$/.test(row.sha||"")&&Number.isSafeInteger(row.size)&&row.size>=16&&row.size<=5*1048576);
}
export function fileUsageAllowed(row){
 return Boolean(row&&row.usage_eligible!==false&&((row.scan_status==="clean"&&typeof row.sha==="string"&&row.sha.length>0&&row.scan_sha===row.sha)||ownCVWithoutScan(row)));
}
// Pure source resolution; caller must first authorize an explicit active company assignment.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function readyLibrary(file){
 return Boolean(file&&uuid.test(file.id)&&uuid.test(file.user_id)&&["general","personalizado"].includes(file.library_kind)&&file.mime==="application/pdf"&&fileUsageAllowed(file)&&/^[a-f0-9]{64}$/.test(file.sha)&&typeof file.name==="string"&&file.name.length>0);
}
export function assignedSource(row,file){
 if(!row)throw Error("CV unavailable");
 if(row.library_file_id){
  if(row.storage_path!==null||!readyLibrary(file)||file.id!==row.library_file_id)throw Error("CV unavailable");
  return {bucket:"cga-mail-files",path:file.user_id+"/"+file.id,filename:file.name};
 }
 throw Error("CV unavailable");
}

export async function verifiedOwnPDF(db,file){
 if(!ownCVWithoutScan(file))return true;
 const r=await db.storage.from("cga-mail-files").download(file.user_id+"/"+file.id);
 if(r.error||!r.data||r.data.size!==file.size)return false;
 const bytes=new Uint8Array(await r.data.arrayBuffer());
 if(bytes.length!==file.size||!(bytes[0]===37&&bytes[1]===80&&bytes[2]===68&&bytes[3]===70&&bytes[4]===45))return false;
 const sha=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
 return sha===file.sha;
}
