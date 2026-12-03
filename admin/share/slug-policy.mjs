export function normalizeSlug(value){
 return String(value||"").normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,64).replace(/-+$/g,"");
}
export function personalizeLink(link,slug){
 if(!/^https:\/\/christianarleo\.com\/descargar\/#t=[A-Za-z0-9_-]{43}$/.test(link))throw Error("Respuesta inválida.");
 if(!slug||normalizeSlug(slug)!==slug)throw Error("Nombre de enlace inválido.");
 const url=new URL(link);url.searchParams.set("documento",slug);return url.href;
}
