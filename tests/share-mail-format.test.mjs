import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeOutgoing, outgoingBody, outgoingRichV2 } from '../supabase/functions/portfolio-crm-mail/mail-format.js';
// Deliberately fictitious token, never a live share or private document.
const link='https://christianarleo.com/descargar/#t='+'A'.repeat(43);
test('plain text preserves the entire download URL',()=>{
 const result=decodeOutgoing('Descargar CV: '+link);
 assert.equal(result.text,'Descargar CV: '+link);
});
test('rich v1 preserves the fragment in anchor and text alternative',()=>{
 const result=decodeOutgoing(outgoingBody('[Descargar CV]('+link+')',true),'cga-rich-v1');
 assert.ok(result.html.includes('href="'+link+'"'));
 assert.ok(result.text.includes(link));
});
test('rich v2 preserves the fragment in anchor and text alternative',()=>{
 const body=outgoingRichV2({v:2,b:[{k:'p',r:[['Descargar CV',{l:link}]]}]});
 const result=decodeOutgoing(body,'cga-rich-v2');
 assert.ok(result.html.includes('href="'+link+'"'));
 assert.ok(result.text.includes(link));
});
test('rich v2 visible URL remains intact but needs explicit link markup for a guaranteed anchor',()=>{
 const body=outgoingRichV2({v:2,b:[{k:'p',r:[[link]]}]});
 const result=decodeOutgoing(body,'cga-rich-v2');
 assert.equal(result.text,link);
 assert.ok(result.html.includes(link));
 assert.ok(!result.html.includes('href='));
});
test('rich v2 rejects non-HTTPS and credential-bearing links',()=>{
 for(const l of ['http://christianarleo.com/descargar/','javascript:alert(1)','https://user:pass@christianarleo.com/descargar/']){
  assert.throws(()=>outgoingRichV2({v:2,b:[{k:'p',r:[['Descargar CV',{l}]]}]}));
 }
});

// Synthetic Cloudflare URL: no real token, no requests or mail sends.
const qaLink='https://compartir.christianarleo.com/descargar/qa-1kb#t='+'a'.repeat(64);
test('Cloudflare slug and fragment survive all outgoing formats',()=>{
 assert.equal(decodeOutgoing(qaLink).text,qaLink);
 const v1=decodeOutgoing(outgoingBody('[Descargar PDF]('+qaLink+')',true),'cga-rich-v1');
 const v2=decodeOutgoing(outgoingRichV2({v:2,b:[{k:'p',r:[['Descargar PDF',{l:qaLink}]]}]}),'cga-rich-v2');
 for(const out of [v1,v2]){assert.ok(out.html.includes('href="'+qaLink+'"'));assert.ok(out.text.includes(qaLink));}
});

test('CRM return selects overview instead of remembered mail tab',async()=>{
 const {readFile}=await import('node:fs/promises');
 const {runInNewContext}=await import('node:vm');
 const source=await readFile(new URL('../admin/panel.js',import.meta.url),'utf8');
 const html=await readFile(new URL('../admin/index.html',import.meta.url),'utf8');
 assert.ok(html.includes('<title>CRM |'));
 assert.match(html,/href="https:\/\/compartir\.christianarleo\.com\/admin\/share\/" target="_blank" rel="noopener noreferrer"[^>]*>Compartir documentos<\/a>/);
 const code=source.slice(source.indexOf('const adminViews='),source.indexOf('function navigateAdmin(view)'));
 assert.ok(code.includes('function readAdminView()'));
 const window={location:{href:'https://christianarleo.com/admin/?view=overview&other=1'},history:{state:null,replaceState(_state,_unused,path){window.location.href=new URL(path,window.location.href).href;}}};
 const sandbox={window,URL,sessionStorage:{getItem:()=> 'mail'}};
 assert.equal(runInNewContext(code+'\nreadAdminView()',sandbox),'overview');
 assert.equal(window.location.href,'https://christianarleo.com/admin/?other=1');
 assert.equal(runInNewContext('readAdminView()',sandbox),'mail');
});
