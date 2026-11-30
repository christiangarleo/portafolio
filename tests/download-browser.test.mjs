import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const script=readFileSync(new URL('../descargar/download.js',import.meta.url),'utf8');
const base='https://gprhevdotoykofrxbufv.supabase.co';
const signed=base+'/storage/v1/object/sign/cga-mail-outbound-share/synthetic/synthetic?token=fixture&download=CV.pdf';
const token='A'.repeat(43);
async function simulate({hash='#t='+token,ok=true,response={status:'ready',url:signed},reject=false}={}){
 const status={textContent:''},fallback={hidden:true,href:''};
 const calls=[],redirects=[],historyCalls=[];
 const context={document:{getElementById:id=>id==='status'?status:fallback},location:{hash,pathname:'/descargar/',assign:url=>redirects.push(url)},history:{replaceState:(...args)=>historyCalls.push(args)},URLSearchParams,URL,AbortSignal,fetch:async(url,options)=>{calls.push({url,options});if(reject)throw Error('network');return {ok,json:async()=>response};}};
 await vm.runInNewContext(script,context);
 return {status,fallback,calls,redirects,historyCalls};
}
test('valid token: POST, no-store, exact signed download and fragment removed',async()=>{const r=await simulate();assert.equal(r.calls.length,1);const {url,options}=r.calls[0];assert.equal(url,base+'/functions/v1/portfolio-crm-share?action=redeem');assert.equal(options.method,'POST');assert.equal(options.cache,'no-store');assert.equal(options.redirect,'error');assert.equal(JSON.parse(options.body).token,token);assert.equal(r.historyCalls[0][2],'/descargar/');assert.deepEqual(r.redirects,[signed]);assert.equal(r.fallback.href,signed);assert.equal(r.fallback.hidden,false);});
for(const [name,opts] of [
 ['missing token',{hash:''}],['malformed token',{hash:'#t=bad'}],['external origin',{response:{status:'ready',url:'https://evil.example/storage/v1/object/sign/cga-mail-outbound-share/a?token=x'}}],['other bucket',{response:{status:'ready',url:base+'/storage/v1/object/sign/cga-mail-files/a?token=x'}}],['unsigned URL',{response:{status:'ready',url:base+'/storage/v1/object/sign/cga-mail-outbound-share/a'}}],['HTTP failure',{ok:false}],['revoked',{response:{status:'unavailable'}}],['network error',{reject:true}],['malformed response URL',{response:{status:'ready',url:'bad'}}]
])test(name+' fails closed',async()=>{const r=await simulate(opts);assert.equal(r.redirects.length,0);assert.equal(r.fallback.hidden,true);assert.ok(r.status.textContent);if(name==='missing token'||name==='malformed token')assert.equal(r.calls.length,0);});
