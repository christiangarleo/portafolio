// REVIEW ONLY. Runtime adapter must be trusted, authorized, and bind all
// operations to the authenticated actor and immutable path. No live credentials.
// No automatic upload, overwrite, deletion, or re-send after ambiguous results.
import { createHash } from 'node:crypto';
const states=new Set(['registered','archived','expired','document_missing_object','main_conflict','association_conflict','conflict','object_missing','intent_missing']);
export function verifyPDF(bytes,intent){
 if(!Buffer.isBuffer(bytes)||bytes.length<1024||bytes.length>31457280||bytes.length!==intent.byte_size||bytes.subarray(0,5).toString('ascii')!=='%PDF-')return false;
 return createHash('sha256').update(bytes).digest('hex')===intent.sha256;
}
export async function recoverCV(id,api){
 let state;
 try{state=await api.status(id);}catch{return {status:'unknown'};}
 if(!state||typeof state.status!=='string')return {status:'unknown'};
 if(states.has(state.status))return {status:state.status};
 if(state.status!=='object_present'||state.id!==id||state.path!=='companies/'+id+'.pdf')return {status:'conflict'};
 let bytes;
 try{bytes=await api.readPrivateObject(state.path);}catch{return {status:'unknown'};}
 if(!verifyPDF(bytes,state))return {status:'content_mismatch'};
 try{if(await api.finalize(id)!==id)return {status:'unknown'};}catch{
  // A failed response is not proof of a failed transaction.
  try{const again=await api.status(id);return {status:states.has(again?.status)&&again.status!=='object_missing'&&again.status!=='intent_missing'?again.status:'unknown'};}catch{return {status:'unknown'};}
 }
 return {status:'registered'};
}
