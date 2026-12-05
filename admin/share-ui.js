// Shared UI flow. All authorization and document validation remain server-side.
export function shareSlug(name){
 return String(name||"").normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\.pdf$/i,"").replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,64).replace(/-+$/g,"")||"documento";
}
export function canShare(row){
 return Boolean(row&&["general","personalizado"].includes(row.library_kind)&&row.mime==="application/pdf"&&!row.library_archived&&row.scan_status==="clean"&&row.scan_sha===row.sha);
}
export async function issueCatalogLink({row,service,dialog,stillCurrent=()=>true,onIssued=()=>{}}){
 if(!canShare(row)||typeof service?.sharePDF!=="function")throw Error("PDF no disponible para compartir.");
 const name=row.library_title||row.name;
 const slug=await dialog.edit("Nombre del enlace (7 días)",shareSlug(name));
 if(slug===null||!stillCurrent())return false;
 if(typeof slug!=="string"||slug.length>64||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))throw Error("Usá letras minúsculas, números y guiones (máximo 64 caracteres).");
 if(!await dialog.confirm("¿Generar enlace para «"+name+"» con vigencia de 7 días? Quien tenga el enlace podrá descargarlo. No se enviará correo.")||!stillCurrent())return false;
 const url=await service.sharePDF(row.id,{slug,days:7});
 if(!stillCurrent())return false;
 onIssued();
 await dialog.edit("Enlace generado (copialo ahora; no se volverá a mostrar)",url);
 return true;
}
