const DEFAULT="Christian Gabriel Arleo";
const fields=Object.freeze({"hola@christianarleo.com":"name_hola","correo@christianarleo.com":"name_correo"});
function checkedName(value){
 if(typeof value!=="string")throw Error("invalid_profile_name");
 const name=value.trim().normalize("NFC");
 if(!name||[...name].length>80||! /^[\p{L}\p{M}\p{N} .’'\-]+$/u.test(name))throw Error("invalid_profile_name");
 return name;
}
export async function readSenderName(db,actor,sender){
 if(!actor||!Object.hasOwn(fields,sender))throw Error("invalid_sender");
 const field=fields[sender],r=await db.from("cga_mail_profiles").select(field).eq("user_id",actor).maybeSingle();
 if(r.error)throw Error("profile_unavailable");
 return r.data?checkedName(r.data[field]):DEFAULT;
}
export function formatProfileFrom(name,sender){
 if(!Object.hasOwn(fields,sender))throw Error("invalid_sender");
 const clean=checkedName(name);
 return (clean===DEFAULT?clean:'"'+clean+'"')+" <"+sender+">";
}
