import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const script=readFileSync(new URL('../descargar/download.js',import.meta.url),'utf8');
const base='https://gprhevdotoykofrxbufv.supabase.co';
const signed=base+'/storage/v1/object/sign/cga-mail-outbound-share/synthetic/synthetic?token=fixture&download=CV.pdf';
const token='A'.repeat(43);
function simulate({hash='#t='+token,ok=true,response={status:'ready',url:signed},reject=false,defer=false,failNavigation=false}={}){
 const elements={status:{textContent:'Preparando descarga…'},title:{textContent:'Preparando tu documento'},loading:{hidden:false},"contact-options":{hidden:true},fallback:{hidden:true,href:'',removeAttribute(key){delete this[key];}}};
 const calls=[],redirects=[],historyCalls=[];let release;
 const context={document:{getElementById:id=>elements[id]},location:{hash,pathname:'/descargar/',assign:url=>{if(failNavigation)throw Error('navigation');redirects.push(url);}},history:{replaceState:(...args)=>historyCalls.push(args)},URLSearchParams,URL,AbortSignal,fetch:async(url,options)=>{calls.push({url,options});if(defer)await new Promise(resolve=>{release=resolve;});if(reject)throw Error('network');return {ok,json:async()=>response};}};
 const done=vm.runInNewContext(script,context);
 return {elements,calls,redirects,historyCalls,done,release};
}
test('pending remains indeterminate, then valid link starts download',async()=>{const r=simulate({defer:true});assert.equal(r.elements.loading.hidden,false);assert.equal(r.elements["contact-options"].hidden,true);assert.equal(r.elements.fallback.hidden,true);r.release();await r.done;const {url,options}=r.calls[0];assert.equal(r.calls.length,1);assert.equal(url,base+'/functions/v1/portfolio-crm-share?action=redeem');assert.equal(options.method,'POST');assert.equal(options.cache,'no-store');assert.equal(options.redirect,'error');assert.equal(JSON.parse(options.body).token,token);assert.equal(r.historyCalls[0][2],'/descargar/');assert.deepEqual(r.redirects,[signed]);assert.equal(r.elements.fallback.href,signed);assert.equal(r.elements.fallback.hidden,false);assert.equal(r.elements.loading.hidden,true);assert.equal(r.elements.title.textContent,'Tu descarga está en marcha');assert.equal(r.elements['contact-options'].hidden,true);});
for(const [name,opts] of [
 ['missing token',{hash:''}],['malformed token',{hash:'#t=bad'}],['external origin',{response:{status:'ready',url:'https://evil.example/storage/v1/object/sign/cga-mail-outbound-share/a?token=x'}}],['other bucket',{response:{status:'ready',url:base+'/storage/v1/object/sign/cga-mail-files/a?token=x'}}],['unsigned URL',{response:{status:'ready',url:base+'/storage/v1/object/sign/cga-mail-outbound-share/a'}}],['HTTP failure',{ok:false}],['revoked',{response:{status:'unavailable'}}],['network error',{reject:true}],['malformed response URL',{response:{status:'ready',url:'bad'}}],['navigation error',{failNavigation:true}]
])test(name+' fails closed',async()=>{const r=simulate(opts);await r.done;assert.equal(r.redirects.length,0);assert.equal(r.elements.fallback.hidden,true);assert.ok(!r.elements.fallback.href);assert.equal(r.elements.loading.hidden,true);assert.equal(r.elements.title.textContent,'Enlace no disponible');assert.equal(r.elements['contact-options'].hidden,false);if(name==='missing token'||name==='malformed token')assert.equal(r.calls.length,0);});
