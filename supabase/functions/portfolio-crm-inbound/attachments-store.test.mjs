import assert from "node:assert/strict";
import {importFromResend} from "./attachments-store.js";
const emailId="4ef9a417-02e9-4d39-ad75-9611e0fcc33c",messageId="12345678-1234-4123-8123-123456789abc",ownerId="87654321-4321-4123-8123-abcdefabcdef",attachmentId="2a0c9ce0-3112-4728-976e-47ddcd16a318";
const bytes=new TextEncoder().encode("%PDF-fixture"),apiKey="synthetic-test-key",cdn="https://cdn.resend.app/"+emailId+"/attachments/"+attachmentId+"?signature=fixture";
const fixture={id:attachmentId,filename:"fixture.pdf",size:bytes.length,content_type:"application/pdf",content_disposition:"attachment",content_id:null,download_url:cdn,expires_at:"2099-01-01T00:00:00.000Z"};
const tables={portfolio_cv_admins:[{user_id:ownerId}],portfolio_crm_files:[],portfolio_crm_inbound_attachments:[]},objects=new Map();
const db={from(table){assert(table in tables);const filters={};const q={select(){return q},eq(k,v){filters[k]=v;return q},async maybeSingle(){return {data:tables[table].find(r=>Object.entries(filters).every(([k,v])=>r[k]===v))||null}},async insert(r){tables[table].push({...r});return {error:null}}};return q},storage:{from(bucket){assert.equal(bucket,"cga-mail-files");return {async upload(path,blob,options){assert.equal(options.upsert,false);assert(path.startsWith(ownerId+"/"));if(objects.has(path))return {error:true};objects.set(path,blob);return {error:null}},async download(path){return {data:objects.get(path)||null}}}}}};
async function boundedBody(body,limit){const b=new Uint8Array(await new Response(body).arrayBuffer());if(b.length>limit)throw Error("size");return b}
let calls=[],item={...fixture},more=false;
globalThis.fetch=async(url,opts)=>{const address=String(url);calls.push(address);assert.equal(opts.redirect,"error");if(address==="https://api.resend.com/emails/receiving/"+emailId+"/attachments?limit=100"){assert.equal(opts.headers.Authorization,"Bearer "+apiKey);return Response.json({object:"list",has_more:more,data:[item]})}assert.equal(address,cdn);assert.equal(opts.headers,undefined);return new Response(bytes)};
const args={db,emailId,messageId,expectedCount:1,apiKey,ownerId,downloadHosts:["cdn.resend.app"],boundedBody};
for(const bad of ["https://evil.invalid/a","https://cdn.resend.app.evil.invalid/a","http://cdn.resend.app/a"]){item={...fixture,download_url:bad};await assert.rejects(importFromResend(args),/invalid_download_origin/);}
item={...fixture,expires_at:"2000-01-01T00:00:00Z"};await assert.rejects(importFromResend(args),/expired_attachment_url/);
item={...fixture};more=true;await assert.rejects(importFromResend(args),/invalid_or_incomplete_attachment_list/);more=false;
assert.equal(objects.size,0);assert.equal(tables.portfolio_crm_files.length,0);
assert.deepEqual(await importFromResend(args),{imported:1,existing:0,rejected:0});
assert.equal(objects.size,1);assert.equal(tables.portfolio_crm_files[0].scan_status,undefined);
assert.equal(tables.portfolio_crm_inbound_attachments.length,1);
const n=calls.length;assert.deepEqual(await importFromResend(args),{imported:0,existing:1,rejected:0});assert.equal(calls.length,n+1);
assert.deepEqual(await importFromResend({...args,expectedCount:101}),{imported:0,existing:0,rejected:101});
assert.equal(calls.length,n+1);console.log("PASS documented Resend adapter contract, origin and expiry validation, no secret forwarding, quarantine and replay");
