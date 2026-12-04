// Pure source resolution; caller must first authorize an explicit active company assignment.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function readyLibrary(file){
 return Boolean(file&&uuid.test(file.id)&&uuid.test(file.user_id)&&["general","personalizado"].includes(file.library_kind)&&file.mime==="application/pdf"&&file.scan_status==="clean"&&/^[a-f0-9]{64}$/.test(file.sha)&&file.scan_sha===file.sha&&typeof file.name==="string"&&file.name.length>0);
}
export function assignedSource(row,file){
 if(!row)throw Error("CV unavailable");
 if(row.library_file_id){
  if(row.storage_path!==null||!readyLibrary(file)||file.id!==row.library_file_id)throw Error("CV unavailable");
  return {bucket:"cga-mail-files",path:file.user_id+"/"+file.id,filename:file.name};
 }
 if(!row.storage_path)throw Error("CV unavailable");
 return {bucket:"cv-personalizados",path:row.storage_path,filename:row.original_filename};
}
