import {PREFIX_V2,parseRichV2} from "./mail-format.js?v=4";
// Small public-facing signature preferences. Never an authorization source.
export const SIGNATURE_KEY="cga_mail_signatures_v1", SIGNATURE_KEY_V2="cga_mail_signatures_v2";
export const SIGNATURE_LIMIT=4, SIGNATURE_BODY_LIMIT=600, SIGNATURE_PRO_BODY_LIMIT=1600, SIGNATURE_BYTES_LIMIT=2400;
const uid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function emptySignatures(version=1){return {version,items:[],defaults:{}};}
export function validateSignatures(input,accounts){
 if(input===undefined||input===null)return emptySignatures();
 if(!input||![1,2].includes(input.version)||!Array.isArray(input.items)||input.items.length>SIGNATURE_LIMIT||!input.defaults||typeof input.defaults!=="object"||Array.isArray(input.defaults))throw Error("Configuración de firmas inválida.");
 const ids=new Set(),items=input.items.map(x=>{
  if(!x||typeof x.id!=="string"||!uid.test(x.id)||ids.has(x.id)||!accounts.includes(x.account)||typeof x.name!=="string"||!x.name.trim()||x.name.trim().length>48||typeof x.body!=="string"||!x.body.trim()||x.body.trim().length>(input.version===2&&x.body.startsWith(PREFIX_V2)?SIGNATURE_PRO_BODY_LIMIT:SIGNATURE_BODY_LIMIT)||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(x.body)||x.body.trim().startsWith("[CGA-RICH-V1]"))throw Error("Revisá los datos de la firma.");
  if(x.body.trim().startsWith(PREFIX_V2)){if(input.version!==2)throw Error("Firma avanzada incompatible.");parseRichV2(x.body);}
  ids.add(x.id);return {id:x.id,account:x.account,name:x.name.trim(),body:x.body.trim()};
 });
 const defaults={};for(const [account,id] of Object.entries(input.defaults)){
  if(!accounts.includes(account)||!items.some(x=>x.id===id&&x.account===account))throw Error("Firma predeterminada inválida.");
  defaults[account]=id;
 }
 const data={version:input.version,items,defaults};if(new TextEncoder().encode(JSON.stringify(data)).length>SIGNATURE_BYTES_LIMIT)throw Error("El total de firmas supera el límite de almacenamiento. Acortá alguna firma.");
 return data;
}
export function editSignature(data,item,makeDefault,accounts){
 const next=validateSignatures(data,accounts),old=next.items.find(x=>x.id===item.id);
 if(old&&old.account!==item.account&&next.defaults[old.account]===old.id)delete next.defaults[old.account];
 next.items=old?next.items.map(x=>x.id===item.id?item:x):[...next.items,item];
 if(makeDefault)next.defaults[item.account]=item.id;
 else if(next.defaults[item.account]===item.id)delete next.defaults[item.account];
 return validateSignatures(next,accounts);
}
export function removeSignature(data,id,accounts){
 const next=validateSignatures(data,accounts);next.items=next.items.filter(x=>x.id!==id);
 for(const account of Object.keys(next.defaults))if(next.defaults[account]===id)delete next.defaults[account];
 return validateSignatures(next,accounts);
}
export function createSignatureStore({auth,actor,accounts,richVersion=1}){
 const version=richVersion===2?2:1,key=version===2?SIGNATURE_KEY_V2:SIGNATURE_KEY;
 function readPreferences(metadata){const direct=metadata?.[key];if(direct!=null){const checked=validateSignatures(direct,accounts);if(checked.version!==version)throw Error("Versión de firmas incompatible.");return checked;}if(version===2){const legacy=validateSignatures(metadata?.[SIGNATURE_KEY],accounts);if(legacy.version!==1)throw Error("Versión anterior incompatible.");return {...legacy,version:2};}return emptySignatures(version);}
 let value=emptySignatures(version),loaded=false,epoch=0,busy=false;
 const snapshot=()=>validateSignatures(value,accounts);
 function guard(id,g){if(!id||actor()!==id||epoch!==g)throw Error("La sesión cambió. Volvé a ingresar.");}
 async function read(id,g){
  guard(id,g);const r=await auth.getUser();guard(id,g);
  if(r.error||r.data?.user?.id!==id)throw Error("No se pudo comprobar la cuenta.");
  return readPreferences(r.data.user.user_metadata);
 }
 return {
  reset(){epoch++;value=emptySignatures(version);loaded=false;},
  init(user){epoch++;value=emptySignatures(version);loaded=false;if(!user||actor()!==user.id)return;value=readPreferences(user.user_metadata);loaded=true;},
  snapshot,
  ready:()=>loaded,isBusy:()=>busy,
  async refresh(){if(busy)throw Error("Hay un guardado activo.");const id=actor(),g=epoch;value=await read(id,g);loaded=true;return snapshot();},
  async save(next,expected){
   if(busy||!loaded)throw Error("Actualizá las firmas antes de guardar.");
   const id=actor(),g=epoch,valid=validateSignatures(next,accounts);if(valid.version!==version)throw Error("Versión de firmas incompatible.");busy=true;
   try{
    const fresh=await read(id,g);
    if(JSON.stringify(fresh)!==JSON.stringify(expected)){value=fresh;throw Error("Las firmas cambiaron en otra sesión. Actualizá y revisá antes de guardar.");}
    guard(id,g);
    const r=await auth.updateUser({data:{[key]:valid}});guard(id,g);
    if(r.error||r.data?.user?.id!==id)throw Error("Guardado no confirmado. Actualizá antes de repetir.");
    const saved=readPreferences(r.data.user.user_metadata);
    if(JSON.stringify(saved)!==JSON.stringify(valid))throw Error("Guardado no confirmado. Actualizá antes de repetir.");
    value=saved;return snapshot();
   }finally{busy=false;}
  }
 };
}
