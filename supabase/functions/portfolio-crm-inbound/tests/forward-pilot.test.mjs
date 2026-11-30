import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {forwardPilot} from '../forward-pilot.mjs';
const fixture=readFileSync(new URL('../fixture.txt',import.meta.url));
const id='11111111-1111-4111-8111-111111111111',aid='22222222-2222-4222-8222-222222222222';
function setup(){
 const event={type:'email.received',data:{email_id:id,received_for:['hola@christianarleo.com'],subject:'CGA-MAIL-QA-046-FORWARD',attachments:[{id:aid,filename:'CGA-MAIL-QA-045.txt'}]}};
 const config={enabled:true,approvedEmailId:id,destination:'fixture@gmail.com',sender:'hola@christianarleo.com',readKey:'test-read',sendKey:'test-send',downloadHosts:['download.example']};
 const meta={id:aid,filename:'CGA-MAIL-QA-045.txt',size:60,content_type:'text/plain',download_url:'https://download.example/fixture',expires_at:'2099-01-01T00:00:00Z'};
 const calls=[];const claims=new Set(); const state={bytes:fixture,fail:false};
 const fetcher=async(url,options)=>{calls.push({url,options});if(url.includes('/attachments?'))return Response.json({object:'list',has_more:false,data:[meta]});if(url.startsWith('https://download.example/'))return new Response(state.bytes);if(state.fail)throw Error('network');return Response.json({id});};
 const args={event,signatureVerified:true,config,claimOnce:async key=>{if(claims.has(key))return false;claims.add(key);return true;},fetcher};
 return {args,event,config,meta,calls,state};
}
test('accepted, exact bytes, no personal content, no release',async()=>{const s=setup();const r=await forwardPilot(s.args);assert.equal(r.status,'accepted');assert.equal(r.release_authorized,false);const p=JSON.parse(s.calls[2].options.body);assert.deepEqual(Buffer.from(p.attachments[0].content,'base64'),fixture);assert.deepEqual(p.to,['fixture@gmail.com']);assert.equal(s.calls[2].options.headers['Idempotency-Key'],'cga-mail-pilot/'+id);assert.equal(s.calls[1].options.headers.Authorization,undefined);});
for(const [name,change,status] of [['disabled',s=>s.config.enabled=false,'disabled'],['unsigned',s=>s.args.signatureVerified=false,'excluded'],['other recipient',s=>s.event.data.received_for=['correo@christianarleo.com'],'excluded'],['other subject',s=>s.event.data.subject='personal','not_fixture'],['other ID',s=>s.config.approvedEmailId=aid,'not_fixture'],['wrong file',s=>s.event.data.attachments[0].filename='other.txt','not_fixture']])test(name,async()=>{const s=setup();change(s);assert.equal((await forwardPilot(s.args)).status,status);assert.equal(s.calls.length,0);});
test('tampered bytes',async()=>{const s=setup();s.state.bytes=Buffer.alloc(60);await assert.rejects(forwardPilot(s.args),/integrity_mismatch/);assert.equal(s.calls.length,2);});
test('oversized download',async()=>{const s=setup();s.state.bytes=Buffer.alloc(61);await assert.rejects(forwardPilot(s.args),/size_limit/);assert.equal(s.calls.length,2);});
test('untrusted download host',async()=>{const s=setup();s.meta.download_url='https://other.example/f';await assert.rejects(forwardPilot(s.args),/download_origin/);assert.equal(s.calls.length,1);});
test('duplicate claim prevents second send',async()=>{const s=setup();await forwardPilot(s.args);assert.equal((await forwardPilot(s.args)).status,'already_claimed');assert.equal(s.calls.filter(x=>x.options.method==='POST').length,1);});
test('uncertain delivery remains claimed',async()=>{const s=setup();s.state.fail=true;assert.equal((await forwardPilot(s.args)).status,'send_uncertain');assert.equal((await forwardPilot(s.args)).status,'already_claimed');});
