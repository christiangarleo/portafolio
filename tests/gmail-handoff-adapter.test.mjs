import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const root=new URL('../supabase/functions/portfolio-crm-inbound/',import.meta.url);
const adapter=readFileSync(new URL('forward-gmail-store.mjs',root),'utf8'),core=readFileSync(new URL('forward-gmail.mjs',root),'utf8');
const emailId='11111111-1111-4111-8111-111111111111',ref='22222222-2222-4222-8222-222222222222',aid='33333333-3333-4333-8333-333333333333';
async function scenario(options={}){
 const events=[],calls=[],sent=[],state={claim:null};
 const env={CGA_MAIL_GMAIL_HANDOFF_ENABLED:'true',CGA_MAIL_GMAIL_DESTINATION:'fixture@gmail.com',RESEND_CRM_INBOUND_API_KEY:'fixture-read',RESEND_CRM_API_KEY:'fixture-send',RESEND_CRM_ATTACHMENT_DOWNLOAD_HOSTS:'cdn.example.test',...options.env};
 const event={type:'email.received',data:{email_id:emailId,received_for:['hola@christianarleo.com'],subject:'Synthetic',from:'sender@example.com',...options.data}};
 const row={id:ref,attachment_count:1};
 const a={id:aid,filename:'fixture.txt',content_type:'text/plain',size:3,download_url:'https://cdn.example.test/fixture',expires_at:'2099-01-01T00:00:00Z',...options.attachment};
 const received={id:emailId,received_for:['hola@christianarleo.com'],attachments:[{id:aid,filename:'fixture.txt'}],text:'NOT FORWARDED',...options.received};
 const db={rpc:async(name,args)=>{assert.equal(name,'reserve_cga_mail_gmail_handoff');assert.deepEqual({...args},{p_ref:ref,p_provider:emailId});events.push('claim');if(options.full)return {data:'quota_deferred',error:null};if(state.claim)return {data:'already_claimed',error:null};state.claim={status:'claimed'};return {data:'claimed',error:null};},from(table){
  if(table==='portfolio_crm_inbound_attachments')return {select:()=>({eq:()=>({limit:async()=>({data:options.infected?[{file_id:aid}]:[],error:null})})})};
  if(table==='portfolio_crm_files')return {select:()=>({in:async()=>({data:[{scan_status:'infected'}],error:null})})};
  assert.equal(table,'cga_mail_gmail_handoffs');
  return {select:()=>({eq:()=>({maybeSingle:async()=>({data:state.claim,error:null})})}),insert:async value=>{events.push('claim');if(options.full||state.claim)return {error:{code:'23505'}};state.claim={...value,status:'claimed'};return {error:null};},update:value=>({eq:()=>({eq:()=>({select:()=>({maybeSingle:async()=>{events.push('finish');state.claim.status=value.status;return {data:{inbound_id:ref},error:null};}})})})})};
 }};
 const fetch=async(url,init)=>{calls.push({url,init});assert.equal(init.redirect,'error');
  if(url==='https://api.resend.com/emails/receiving/'+emailId)return Response.json(received);
  if(url==='https://api.resend.com/emails/receiving/'+emailId+'/attachments?limit=100')return Response.json({object:'list',has_more:false,data:[a]});
  if(url==='https://cdn.example.test/fixture')return new Response('QA\n');
  if(url==='https://api.resend.com/emails'){assert.equal(state.claim.status,'claimed');events.push('send');sent.push(JSON.parse(init.body));if(options.uncertain)throw Error('timeout');return Response.json({id:'44444444-4444-4444-8444-444444444444'});}
  throw Error('unexpected URL');
 };
 const context=vm.createContext({Deno:{env:{get:k=>env[k]}},fetch,URL,AbortSignal,TextDecoder,Uint8Array});
 const coreModule=new vm.SourceTextModule(core,{context});
 // File type/byte validation is a separate dependency; this integration uses a synthetic TXT stub.
 const format=new vm.SyntheticModule(['fileName','checkFileBytes','base64File'],function(){this.setExport('fileName',name=>({mime:name.endsWith('.txt')?'text/plain':'invalid'}));this.setExport('checkFileBytes',(bytes,mime)=>mime==='text/plain'&&Buffer.from(bytes).toString()==='QA\n');this.setExport('base64File',bytes=>Buffer.from(bytes).toString('base64'));},{context});
 const module=new vm.SourceTextModule(adapter,{context});
 await module.link(spec=>spec==='./forward-gmail.mjs'?coreModule:format);await module.evaluate();
 const boundedBody=async(body,max)=>{const bytes=new Uint8Array(await new Response(body).arrayBuffer());if(bytes.length>max)throw Error('size');return bytes;};
 return {run:()=>module.namespace.handoffGmail({db,event,row,boundedBody}),calls,sent,state,events};
}
test('transport routes fixed recipient and claims before send; excludes original body',async()=>{const s=await scenario();assert.equal(await s.run(),'accepted');assert.deepEqual(s.events,['claim','send','finish']);assert.equal(s.sent.length,1);const p=s.sent[0];assert.deepEqual(p.to,['fixture@gmail.com']);assert.equal(p.from,'hola@christianarleo.com');assert.equal(p.subject,'CGA-ADJUNTOS-'+ref);assert.equal(p.attachments[0].content,Buffer.from('QA\n').toString('base64'));assert.ok(!JSON.stringify(p).includes('NOT FORWARDED'));assert.equal(s.calls.at(-1).init.headers['Idempotency-Key'],'cga-gmail/'+emailId);const count=s.calls.length;assert.equal(await s.run(),'already_claimed');assert.equal(s.calls.length,count);});
for(const [name,opts,expected] of [
 ['disabled',{env:{CGA_MAIL_GMAIL_HANDOFF_ENABLED:'false'}},'excluded'],['other mailbox',{data:{received_for:['correo@christianarleo.com']}},'excluded'],['known infected',{infected:true},'blocked_known_infected'],['provider envelope mismatch',{received:{received_for:['correo@christianarleo.com']}},'blocked_route'],['daily slots exhausted',{full:true},'quota_deferred']
])test(name+' never sends',async()=>{const s=await scenario(opts);assert.equal(await s.run(),expected);assert.equal(s.sent.length,0);});
for(const [name,attachment] of [['foreign download host',{download_url:'https://evil.example/fixture'}],['expired download URL',{expires_at:'2000-01-01T00:00:00Z'}]])test(name+' fails closed',async()=>{const s=await scenario({attachment});await assert.rejects(s.run(),/handoff_download_origin/);assert.equal(s.sent.length,0);assert.equal(s.state.claim,null);});
test('uncertain send is recorded once and never resent',async()=>{const s=await scenario({uncertain:true});assert.equal(await s.run(),'send_uncertain');assert.equal(s.state.claim.status,'send_uncertain');assert.equal(await s.run(),'already_claimed');assert.equal(s.sent.length,1);});
