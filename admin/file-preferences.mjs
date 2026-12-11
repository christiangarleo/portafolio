const MAX_TAGS=8,MAX_TAG_LENGTH=32;
export function normalizeFileTags(value){
 const input=Array.isArray(value)?value:typeof value==="string"?value.split(","):null;
 if(!input||input.length>MAX_TAGS)throw new TypeError("Usá hasta 8 etiquetas.");
 const out=[],seen=new Set();
 for(const raw of input){
  if(typeof raw!=="string")throw new TypeError("Etiqueta inválida.");
  const tag=raw.trim().normalize("NFC");
  if(!tag)continue;
  if(tag.length>MAX_TAG_LENGTH||!/^[\p{L}\p{N}][\p{L}\p{N} _-]*$/u.test(tag))throw new TypeError("Cada etiqueta admite hasta 32 letras, números, espacios, guiones o guiones bajos.");
  const key=tag.toLocaleLowerCase("es");
  if(seen.has(key))throw new TypeError("No repitas etiquetas.");
  seen.add(key);out.push(tag);
 }
 if(out.length>MAX_TAGS)throw new TypeError("Usá hasta 8 etiquetas.");
 return out;
}
