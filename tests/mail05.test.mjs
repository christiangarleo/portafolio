import {test} from 'node:test';
import assert from 'node:assert/strict';
import {forwardGmail} from '../supabase/functions/portfolio-crm-inbound/forward-gmail.mjs';
import {validUpload,validToken,validDays,planRedemption} from '../supabase/functions/portfolio-crm-share/share-policy.mjs';
const id='11111111-1111-4111-8111-111111111111',ref='22222222-2222-4222-8222-222222222222',aid='33333333-3333-4333-8333-333333333333';
function setup(){
 const row={id:ref,attachment_count:1},event={type:'email.received',data:{email_id:id,received_for:['hola@christianarleo.com'],subject:'Documento',from:'test@example.com'}};
 const a={id:aid,filename:'doc.txt',content_type:'text/plain',size:3};let sends=0,claimed=false;
 const io={existing:async()=>claimed,received:async()=>({id,received_for:['hola@christianarleo.com'],attachments:[a]}),list:async()=>({object:'list',has_more:false,data:[a]}),validName:()=>true,download:async()=>new Uint8Array([1,2,3]),validBytes:()=>true,base64:bytes=>Buffer.from(bytes).toString('base64'),claim:async()=>{if(claimed)return 'already_claimed';claimed=true;return 'claimed';},send:async p=>{assert.equal(p.subject,'CGA-ADJUNTOS-'+ref);assert.equal(p.attachments[0].content,'AQID');assert.equal(p.idempotencyKey,'cga-gmail/'+id);sends++;return true;},finish:async()=>{}};
 return {args:{event,row,enabled:true,io},event,row,a,io,sends:()=>sends};
}
for(const [name,change,expected,sends=0] of [
 ['accept',()=>{},'accepted',1],['disabled',s=>s.args.enabled=false,'excluded'],['other recipient',s=>s.event.data.received_for=['correo@christianarleo.com'],'excluded'],['mixed recipients',s=>s.event.data.received_for=['hola@christianarleo.com','correo@christianarleo.com'],'excluded'],['missing envelope',s=>delete s.event.data.received_for,'excluded'],['loop subject',s=>s.event.data.subject='CGA-ADJUNTOS-loop','excluded'],['loop sender',s=>s.event.data.from='hola@christianarleo.com','excluded'],['no attachments',s=>s.row.attachment_count=0,'excluded'],['count limit',s=>s.row.attachment_count=5,'blocked_limits'],['provider mismatch',s=>s.io.received=async()=>({id,received_for:['correo@christianarleo.com']}),'blocked_route'],['zip',s=>s.a.content_type='application/zip','blocked_metadata'],['wrong length',s=>s.io.download=async()=>new Uint8Array(2),'blocked_content'],['quota',s=>s.io.claim=async()=>'quota_deferred','quota_deferred'],['network uncertain',s=>s.io.send=async()=>{throw Error('network')},'send_uncertain']
])test(name,async()=>{const s=setup();change(s);assert.equal(await forwardGmail(s.args),expected);assert.equal(s.sends(),sends);});
test('duplicate',async()=>{const s=setup();assert.equal(await forwardGmail(s.args),'accepted');assert.equal(await forwardGmail(s.args),'already_claimed');assert.equal(s.sends(),1);});
const sample={own:true,days:7,filename:'CV.pdf',b64:'JVBERi0='};
for(const [name,actual,expected] of [['valid PDF request',validUpload(sample),true],['not owner',validUpload({...sample,own:false}),false],['exe',validUpload({...sample,filename:'CV.exe'}),false],['days 8',validUpload({...sample,days:8}),false],['days 0',validUpload({...sample,days:0}),false],['invalid base64',validUpload({...sample,b64:'!!!?'}),false],['token length correct',validToken('A'.repeat(43)),true],['short token',validToken('A'.repeat(42)),false],['invalid token',validToken('A'.repeat(43)+'!'),false],['one day',validDays(1),true],['fractional day',validDays(1.5),false]])test(name,()=>assert.equal(actual,expected));
const now=Date.parse('2026-11-30T12:00:00Z'),expiry=new Date(now+60000).toISOString();
test('first redemption',()=>assert.deepEqual(planRedemption(0,expiry,now),{next:1,seconds:30}));
test('tenth redemption',()=>assert.deepEqual(planRedemption(9,expiry,now),{next:10,seconds:30}));
test('eleventh blocked',()=>assert.equal(planRedemption(10,expiry,now),null));
test('invalid count blocked',()=>assert.equal(planRedemption(-1,expiry,now),null));
test('invalid expiry blocked',()=>assert.equal(planRedemption(0,'invalid',now),null));
test('expired blocked',()=>assert.equal(planRedemption(0,new Date(now).toISOString(),now),null));
test('short expiry',()=>assert.deepEqual(planRedemption(0,new Date(now+5000).toISOString(),now),{next:1,seconds:5}));
