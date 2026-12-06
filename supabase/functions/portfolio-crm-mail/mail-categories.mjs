export const MAIL_CATEGORIES=Object.freeze([
 "clientes","prospectos","proyectos","preventa","general","proveedores",
 "alianzas","administrativo","personal","publicidad","alertas"
]);
const allowed=new Set(MAIL_CATEGORIES);
export function normalizeMailCategories(value){
 if(!Array.isArray(value)||value.length<1||value.length>MAIL_CATEGORIES.length)throw new TypeError("invalid_category");
 const seen=new Set();
 for(const category of value){
  if(typeof category!=="string"||!allowed.has(category)||seen.has(category))throw new TypeError("invalid_category");
  seen.add(category);
 }
 return [...seen].sort();
}
