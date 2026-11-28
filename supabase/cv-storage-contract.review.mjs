// REVIEW ONLY — server-side Storage SDK contract. No credentials or live endpoint.
// A trusted control adapter must authenticate actor and bind intent and finalization.
// Production must prevent direct writes and use an immutable object path.
import {verifyPDF} from './cv-recovery.review.mjs';
const ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX=31457280;
export function createStorageReview({storage,authorize,inspect,finalize,scan}){
 const bucket=storage.from('cv-personalizados');
 async function context(id){
  if(typeof id!=='string'||!ID.test(id))throw Error('invalid_id');
  const actor=await authorize();if(!actor?.id)throw Error('forbidden');
  const state=await inspect(id,actor.id);
  if(!state||state.actor_id!==actor.id||state.id!==id||state.path!=='companies/'+id+'.pdf'||!Number.isInteger(state.byte_size)||state.byte_size<1024||state.byte_size>MAX)throw Error('forbidden');
  return {actor,state};
 }
 async function checked(bytes,s){
  if(!verifyPDF(bytes,s))return 'content_mismatch';
  if(typeof scan!=='function')return 'scan_unavailable';
  try{return await scan(bytes)===true?'verified':'quarantine';}catch{return 'scan_unavailable';}
 }
 async function recover(id){
  const {actor,state}=await context(id);
  if(state.status!=='object_present')return {status:state.status};
  const r=await bucket.download(state.path,{}, {cache:'no-store',signal:AbortSignal.timeout(10000)});
  if(r.error||!r.data)return {status:'unknown'};
  if(r.data.size!==state.byte_size||r.data.size>MAX)return {status:'content_mismatch'};
  const bytes=Buffer.from(await r.data.arrayBuffer());
  const verdict=await checked(bytes,state);if(verdict!=='verified')return {status:verdict};
  const current=await context(id);
  if(current.actor.id!==actor.id||current.state.sha256!==state.sha256||current.state.byte_size!==state.byte_size||current.state.path!==state.path)return {status:'conflict'};
  if(current.state.status!=='object_present')return {status:current.state.status};
  try{if(await finalize(id,actor.id)!==id)return {status:'unknown'};}catch{return {status:'unknown'};}
  return {status:'registered'};
 }
 async function upload(id,bytes){
  const {state}=await context(id);
  if(state.status!=='object_missing')return {status:state.status};
  const verdict=await checked(bytes,state);if(verdict!=='verified')return {status:verdict};
  const current=await context(id);
  if(current.state.status!=='object_missing'||current.state.sha256!==state.sha256||current.state.path!==state.path)return {status:'conflict'};
  try{const r=await bucket.upload(state.path,bytes,{contentType:'application/pdf',cacheControl:'0',upsert:false});if(r.error)return {status:'unknown'};}catch{return {status:'unknown'};}
  return recover(id);
 }
 return {upload,recover};
}
