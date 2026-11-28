import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createStorageReview} from './cv-storage-contract.review.mjs';
const id='00000000-0000-4000-8000-000000000051',actor='qa-actor',bytes=Buffer.alloc(1024,32);bytes.write('%PDF-1.7');
let n=0;
function mock(opt={}){
 let stored=null,writes=0,finals=0;const state={id,actor_id:actor,path:'companies/'+id+'.pdf',byte_size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
 const api=createStorageReview({storage:{from:name=>{assert.equal(name,'cv-personalizados');return {upload:async(path,b,options)=>{assert.equal(path,state.path);assert.equal(options.upsert,false);writes++;stored=Buffer.from(b);return {error:null}},download:async()=>({data:new Blob([stored]),error:null})}}},authorize:async()=>({id:actor}),inspect:async()=>({...state,status:finals?'registered':stored?'object_present':'object_missing'}),finalize:async()=>{finals++;return id},scan:async()=>true,...opt});
 return {api,writes:()=>writes,finals:()=>finals};
}
async function check(name,fn){await fn();n++;console.log('PASS '+name)}
await check('storage contract uploads once and checks readback',async()=>{const m=mock();assert.equal((await m.api.upload(id,bytes)).status,'registered');assert.equal(m.writes(),1);assert.equal(m.finals(),1);assert.equal((await m.api.upload(id,bytes)).status,'registered');assert.equal(m.writes(),1)});
await check('scanner unavailable fails closed',async()=>{const m=mock({scan:undefined});assert.equal((await m.api.upload(id,bytes)).status,'scan_unavailable');assert.equal(m.writes(),0)});
await check('scanner rejects without writing',async()=>{const m=mock({scan:async()=>false});assert.equal((await m.api.upload(id,bytes)).status,'quarantine');assert.equal(m.writes(),0)});
await check('wrong bytes blocked',async()=>{const m=mock();const b=Buffer.from(bytes);b[99]=65;assert.equal((await m.api.upload(id,b)).status,'content_mismatch');assert.equal(m.writes(),0)});
await check('unauthorized actor denied',async()=>{const m=mock({authorize:async()=>null});await assert.rejects(m.api.upload(id,bytes),/forbidden/);assert.equal(m.writes(),0)});
await check('cross actor intent denied',async()=>{const m=mock({authorize:async()=>({id:'other'})});await assert.rejects(m.api.upload(id,bytes),/forbidden/);assert.equal(m.writes(),0)});
await check('invalid path id denied',async()=>{const m=mock();await assert.rejects(m.api.upload('../other',bytes),/invalid_id/);assert.equal(m.writes(),0)});
console.log(JSON.stringify({passes:n,failures:0,scope:'mock Storage SDK contract and injected scan gate; not actual Supabase or scanner'}));
