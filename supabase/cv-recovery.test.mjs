import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { recoverCV,verifyPDF } from './cv-recovery.review.mjs';
const id='00000000-0000-4000-8000-000000000041';
const bytes=Buffer.alloc(1024,32);bytes.write('%PDF-1.7');
const good={status:'object_present',id,path:'companies/'+id+'.pdf',byte_size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
let count=0;
async function test(name,fn){await fn();console.log('PASS '+name);count++;}
function mock(overrides={}){let finalizations=0;return {api:{status:async()=>good,readPrivateObject:async()=>bytes,finalize:async()=>{finalizations++;return id;},...overrides},count:()=>finalizations};}
await test('valid bytes and hash',()=>assert(verifyPDF(bytes,good)));
await test('recovery finalizes once',async()=>{const m=mock();assert.deepEqual(await recoverCV(id,m.api),{status:'registered'});assert.equal(m.count(),1);});
for(const status of ['registered','archived','expired','document_missing_object','main_conflict','association_conflict','conflict','object_missing','intent_missing']){
 await test('no mutation for '+status,async()=>{const m=mock({status:async()=>({status})});assert.deepEqual(await recoverCV(id,m.api),{status});assert.equal(m.count(),0);});
}
await test('incorrect path rejected',async()=>{const m=mock({status:async()=>({...good,path:'companies/other.pdf'})});assert.equal((await recoverCV(id,m.api)).status,'conflict');assert.equal(m.count(),0);});
await test('hash mismatch prevents registration',async()=>{const altered=Buffer.from(bytes);altered[100]=65;const m=mock({readPrivateObject:async()=>altered});assert.equal((await recoverCV(id,m.api)).status,'content_mismatch');assert.equal(m.count(),0);});
await test('invalid magic prevents registration',async()=>{const altered=Buffer.alloc(1024);const m=mock({status:async()=>({...good,sha256:createHash('sha256').update(altered).digest('hex')}),readPrivateObject:async()=>altered});assert.equal((await recoverCV(id,m.api)).status,'content_mismatch');assert.equal(m.count(),0);});
await test('storage read failure is unknown',async()=>{const m=mock({readPrivateObject:async()=>{throw Error('timeout')}});assert.equal((await recoverCV(id,m.api)).status,'unknown');assert.equal(m.count(),0);});
await test('status failure is unknown',async()=>{const m=mock({status:async()=>{throw Error('timeout')}});assert.equal((await recoverCV(id,m.api)).status,'unknown');assert.equal(m.count(),0);});
await test('lost commit response is reconciled once',async()=>{let calls=0,attempts=0;const m=mock({status:async()=>++calls===1?good:{status:'registered'},finalize:async()=>{attempts++;throw Error('timeout')}});assert.equal((await recoverCV(id,m.api)).status,'registered');assert.equal(attempts,1);});
await test('unconfirmed commit is not retried',async()=>{let attempts=0;const m=mock({finalize:async()=>{attempts++;throw Error('timeout')}});assert.equal((await recoverCV(id,m.api)).status,'unknown');assert.equal(attempts,1);});
console.log(JSON.stringify({passes:count,failures:0,scope:'synthetic adapter and bytes'}));
