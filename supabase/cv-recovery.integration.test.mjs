import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { startReview } from './cv-recovery.integration.mjs';
const app=await startReview(), bytes=Buffer.alloc(1024,32);bytes.write('%PDF-1.7');
const headers={Cookie:app.cookie,Origin:app.origin};let browser,passes=0;
const pass=label=>{console.log('PASS '+label);passes++;};
const api=async(path,options={})=>fetch(app.origin+path,{...options,headers:{...headers,...options.headers}});
try{
 assert.equal((await fetch(app.origin+'/api/intents')).status,401);pass('unauthenticated HTTP rejected');
 assert.equal((await api('/api/intents',{method:'POST',headers:{Origin:'https://example.invalid'}})).status,403);pass('cross-origin mutation rejected');
 browser=await chromium.launch({headless:true});
 const c=await browser.newContext({viewport:{width:390,height:844}});await c.addCookies([{name:'cga_review',value:app.cookie.split('=')[1],url:app.origin,httpOnly:true,sameSite:'Strict'}]);const page=await c.newPage();
 const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(app.origin);
 await page.locator('#ruc').fill('QA-B');await page.locator('#company').fill('Empresa B');await page.locator('#role').fill('QA UI');await page.locator('#pdf').setInputFiles({name:'integration.pdf',mimeType:'application/pdf',buffer:bytes});await page.getByRole('button',{name:'Preparar carga'}).click();
 await page.waitForFunction(()=>document.querySelector('#result').dataset.state==='reserved');const id=await page.locator('#intent').inputValue();assert(id);pass('browser reserves durable upload');
 await page.reload();await page.locator('#intent').selectOption(id);await page.locator('#status').click();await page.waitForFunction(()=>document.querySelector('#result').dataset.state==='object_missing');pass('reload resumes intent from database');
 const wrong=Buffer.from(bytes);wrong[99]=65;await page.locator('#resume').setInputFiles({name:'integration.pdf',mimeType:'application/pdf',buffer:wrong});await page.locator('#upload').click();await page.waitForFunction(()=>document.querySelector('#result').dataset.state==='content_mismatch');pass('server rejects changed bytes');
 await page.locator('#resume').setInputFiles({name:'integration.pdf',mimeType:'application/pdf',buffer:bytes});await page.locator('#upload').click();await page.waitForFunction(()=>document.querySelector('#result').dataset.state==='registered');pass('manual resume writes real fixture bytes and registers PostgreSQL');
 await page.locator('#recover').click();await page.waitForFunction(()=>document.querySelector('#result').dataset.state==='registered');assert.equal((await (await api('/api/intents/'+id)).json()).status,'registered');pass('registered retry reconciles without duplicate');
 const second=randomUUID();const payload={id:second,ruc:'QA-B',company_name:'Empresa B',role_name:'QA interruption',original_filename:'interrupted.pdf',make_main:false,byte_size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
 assert.equal((await (await api('/api/intents',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)})).json()).status,'reserved');
 // Simulate crash after atomic filesystem publish but before metadata mirror.
 await writeFile(join(app.dir,second+'.pdf'),bytes,{flag:'wx',mode:0o600});
 assert.equal((await (await api('/api/intents/'+second)).json()).status,'bytes_pending_metadata');
 assert.equal((await (await api('/api/intents/'+second+'/recover',{method:'POST'})).json()).status,'registered');pass('recovers bytes written before metadata');
 assert.equal((await api('/api/intents/'+second+'/upload',{method:'PUT',headers:{'Content-Type':'application/pdf'},body:bytes})).status,409);pass('no overwrite of registered file');
 assert.deepEqual(errors,[]);pass('browser has no JS errors');
 console.log(JSON.stringify({passes,failures:0,scope:'loopback browser, real PostgreSQL fixture, private filesystem, synthetic session'}));
}finally{await browser?.close();await app.close();}
