export const PROFILE_TABLE="cga_mail_profiles";
export const PROFILE_ACCOUNTS=Object.freeze(["hola@christianarleo.com","correo@christianarleo.com"]);
export const PROFILE_DEFAULT_NAME="Christian Gabriel Arleo";
export const PHOTO_LIMIT=150000;
export function defaultProfile(){return {name_hola:PROFILE_DEFAULT_NAME,name_correo:PROFILE_DEFAULT_NAME,default_sender:PROFILE_ACCOUNTS[0],photo:null};}
export function validateName(value){
 if(typeof value!=="string")throw Error("Nombre inválido.");
 const name=value.trim().normalize("NFC");
 if(!name||[...name].length>80||! /^[\p{L}\p{M}\p{N} .’'\-]+$/u.test(name))throw Error("Usá un nombre de hasta 80 caracteres, sin símbolos de correo.");
 return name;
}
export function validateProfile(value){
 if(!value||!PROFILE_ACCOUNTS.includes(value.default_sender))throw Error("Remitente inválido.");
 const photo=value.photo??null;
 if(photo!==null&&(typeof photo!=="string"||photo.length>PHOTO_LIMIT||! /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(photo)))throw Error("Fotografía inválida.");
 return {name_hola:validateName(value.name_hola),name_correo:validateName(value.name_correo),default_sender:value.default_sender,photo};
}
const fields="revision,name_hola,name_correo,default_sender,photo";
export function createProfileStore({sb,actor}){
 let epoch=0,busy=false;
 const guard=(id,g)=>{if(!id||id!==actor()||g!==epoch)throw Error("La sesión cambió. Volvé a ingresar.");};
 async function load(){
  const id=actor(),g=epoch;guard(id,g);
  const r=await sb.from(PROFILE_TABLE).select(fields).eq("user_id",id).maybeSingle();guard(id,g);
  if(r.error)throw Error("No se pudo cargar el perfil.");
  return {revision:r.data?.revision??null,value:validateProfile(r.data??defaultProfile())};
 }
 async function save(value,expectedRevision){
  if(busy)throw Error("Hay un guardado activo.");
  const id=actor(),g=epoch;guard(id,g);
  const payload={...validateProfile(value),revision:crypto.randomUUID()};
  busy=true;
  try{
   const q=sb.from(PROFILE_TABLE);
   const request=expectedRevision===null?q.insert({...payload,user_id:id}):q.update(payload).eq("user_id",id).eq("revision",expectedRevision);
   const r=await request.select(fields).maybeSingle();guard(id,g);
   if(r.error||!r.data||r.data.revision!==payload.revision)throw Error("Guardado no confirmado. Actualizá el perfil antes de volver a guardar.");
   return {revision:r.data.revision,value:validateProfile(r.data)};
  }finally{busy=false;}
 }
 async function preferredSender(){
  const id=actor(),g=epoch;guard(id,g);
  const r=await sb.from(PROFILE_TABLE).select("default_sender").eq("user_id",id).maybeSingle();guard(id,g);
  if(r.error)throw Error("No se pudo consultar el remitente predeterminado.");
  return PROFILE_ACCOUNTS.includes(r.data?.default_sender)?r.data.default_sender:PROFILE_ACCOUNTS[0];
 }
 return {load,save,preferredSender,reset(){epoch++;},isBusy:()=>busy};
}
export async function encodeProfilePhoto(file){
 if(!file||!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size>8*1024*1024||file.size===0)throw Error("Elegí una imagen JPG, PNG o WebP de hasta 8 MB.");
 const image=await createImageBitmap(file);
 try{
  if(!image.width||!image.height||image.width*image.height>25000000)throw Error("La imagen supera el tamaño permitido.");
  const side=Math.min(image.width,image.height),canvas=document.createElement("canvas");canvas.width=canvas.height=256;
  const ctx=canvas.getContext("2d");if(!ctx)throw Error("No se pudo preparar la imagen.");
  ctx.fillStyle="#ffffff";ctx.fillRect(0,0,256,256);
  ctx.drawImage(image,(image.width-side)/2,(image.height-side)/2,side,side,0,0,256,256);
  const data=canvas.toDataURL("image/jpeg",0.82);
  validateProfile({...defaultProfile(),photo:data});return data;
 }finally{image.close();}
}
