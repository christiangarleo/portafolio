import { eligible } from './forward-policy.mjs';

// Synthetic-only adapter. Caller must corroborate the exact approved synthetic event with authenticated Resend API data first.
// claimOnce must be durable/atomic in a future cloud integration; no automatic retry.
const NAME = 'CGA-MAIL-QA-045.txt';
const SHA = '6b740c2d8fa50310f362d8135657d4bcbfd94f33dd8b667a973163963dad7247';
const SIZE = 60;
const SUBJECT = 'CGA-MAIL-QA-045-BCC';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GMAIL = /^[a-z0-9][a-z0-9.+_-]*@gmail\.com$/i;
const sha256 = async b => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b)), x => x.toString(16).padStart(2,'0')).join('');
async function bounded(response, limit) {
  if (!response.ok || !response.body) throw Error('provider_unavailable');
  const reader=response.body.getReader(); const chunks=[]; let n=0;
  try { for (;;) { const {done,value}=await reader.read(); if(done) break; n+=value.length; if(n>limit){await reader.cancel();throw Error('size_limit');} chunks.push(value); } }
  finally { reader.releaseLock(); }
  const bytes=new Uint8Array(n); let i=0; for(const c of chunks){bytes.set(c,i);i+=c.length;} return bytes;
}
const json = async r => JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await bounded(r,65536)));
export async function forwardPilot({event,providerVerified=false,config={},claimOnce,fetcher=fetch}) {
  if (config.enabled !== true) return {status:'disabled'};
  if (providerVerified !== true || !eligible(event)) return {status:'excluded'};
  const d=event.data, id=d.email_id;
  if (!UUID.test(id??'') || id!==config.approvedEmailId || d.subject!==SUBJECT || !Array.isArray(d.attachments) || d.attachments.length!==1 || d.attachments[0]?.filename!==NAME || !UUID.test(d.attachments[0]?.id??'')) return {status:'not_fixture'};
  if (!GMAIL.test(config.destination??'') || config.sender!=='hola@christianarleo.com' || !config.readKey || !config.sendKey || !Array.isArray(config.downloadHosts) || !config.downloadHosts.length || typeof claimOnce!=='function') throw Error('configuration_required');
  const get=(url,headers={})=>fetcher(url,{headers,redirect:'error',signal:AbortSignal.timeout(10000)});
  const list=await json(await get('https://api.resend.com/emails/receiving/'+id+'/attachments?limit=100',{Authorization:'Bearer '+config.readKey}));
  const a=list?.data?.[0];
  if(list?.object!=='list'||list.has_more!==false||!Array.isArray(list.data)||list.data.length!==1||a?.id!==d.attachments[0].id||a.filename!==NAME||a.size!==SIZE||a.content_type!=='text/plain') throw Error('attachment_mismatch');
  const url=new URL(a.download_url);
  if(url.protocol!=='https:'||url.username||url.password||url.port||!config.downloadHosts.includes(url.hostname)||!Number.isFinite(Date.parse(a.expires_at))||Date.parse(a.expires_at)<=Date.now()) throw Error('download_origin');
  const bytes=await bounded(await get(url.href),SIZE);
  if(bytes.length!==SIZE||await sha256(bytes)!==SHA) throw Error('integrity_mismatch');
  const key='cga-mail-pilot/'+id;
  if(await claimOnce(key)!==true) return {status:'already_claimed'};
  // Never copy original sender/body/CC/BCC or arbitrary headers. No release permission.
  const payload={from:config.sender,to:[config.destination],subject:'CGA-MAIL-QA-047-RECEIVED',text:'Synthetic CGA Mail integrity test.',attachments:[{filename:NAME,content:btoa(String.fromCharCode(...bytes)),content_type:'text/plain'}]};
  try {
    const result=await json(await fetcher('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+config.sendKey,'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(10000)}));
    if(typeof result?.id!=='string'||!UUID.test(result.id)) return {status:'send_uncertain',release_authorized:false};
    return {status:'accepted',sha256:SHA,release_authorized:false};
  } catch { return {status:'send_uncertain',release_authorized:false}; }
}
