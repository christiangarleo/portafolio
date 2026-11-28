// Isolated integration harness. Not a deployable Supabase/production service.
import { createServer } from 'node:http';
import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, open, link, unlink, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verifyPDF, recoverCV } from './cv-recovery.review.mjs';
const MAX=30*1024*1024, uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const actor='00000000-0000-4000-8000-000000000001', email='admin@example.invalid';
function db(query,params={}){
 if(process.env.PGHOST!=='127.0.0.1'||process.env.PGDATABASE!=='cga_cv_qa'||process.env.PGUSER!=='postgres')throw Error('fixture only');
 const args=['-X','-qAt','-v','ON_ERROR_STOP=1'];
 for(const [k,v] of Object.entries(params))args.push('-v',k+'='+String(v??''));
 const input="SET ROLE cga_cv_qa_worker;\nSET request.jwt.claim.sub='"+actor+"';\nSET request.jwt.claim.email='"+email+"';\n"+query+'\n';
 const r=spawnSync('psql',args,{input,encoding:'utf8',timeout:10000,maxBuffer:1024*1024});
 if(r.status!==0)throw Error('database operation not confirmed');
 return r.stdout.trim();
}
function status(id){return JSON.parse(db("SELECT public.cga_cv_recovery_status_review(:'id'::uuid);",{id}));}
async function bounded(req,limit){
 const declared=req.headers['content-length'];
 if(declared!==undefined&&(!/^\d+$/.test(declared)||Number(declared)>limit))throw Object.assign(Error('too large'),{status:413});
 let n=0;const parts=[];for await(const b of req){n+=b.length;if(n>limit)throw Object.assign(Error('too large'),{status:413});parts.push(b);}
 return Buffer.concat(parts,n);
}
export async function startReview(){
 if(process.env.PGHOST!=='127.0.0.1'||process.env.PGDATABASE!=='cga_cv_qa'||process.env.PGUSER!=='postgres')throw Error('fixture only');
 const dir=await mkdtemp(join(tmpdir(),'cga-cv-qa-')), token=randomBytes(32).toString('hex'), busy=new Set();
 const cookie='cga_review='+token;
 const html=await readFile(new URL('../admin/cv-recovery.review.html',import.meta.url),'utf8');
 const js=await readFile(new URL('../admin/cv-recovery.review.js',import.meta.url),'utf8');
 let origin;
 const pathFor=id=>{if(!uuid.test(id))throw Error('invalid id');return join(dir,id+'.pdf');};
 async function readBytes(id){
  let f;try{f=await open(pathFor(id),'r');const s=await f.stat();if(!s.isFile()||s.size>MAX||s.size<1024)throw Error('invalid size');const buf=Buffer.alloc(s.size);const r=await f.read(buf,0,s.size,0);if(r.bytesRead!==s.size||(await f.stat()).size!==s.size)throw Error('changed bytes');return buf;}
  catch(e){if(e.code==='ENOENT')return null;throw e;}finally{await f?.close();}
 }
 async function mirror(id){db("INSERT INTO storage.objects(bucket_id,name) VALUES('cv-personalizados','companies/'||:'id'||'.pdf') ON CONFLICT DO NOTHING;",{id});}
 async function inspect(id){
  let s=status(id);if(!['object_missing','object_present','registered'].includes(s.status))return s;
  const b=await readBytes(id);
  if(!b)return s.status==='object_missing'?s:{status:'document_missing_object'};
  if(!verifyPDF(b,s))return {status:'content_mismatch'};
  if(s.status==='object_missing')return {...s,status:'bytes_pending_metadata'};
  return s;
 }
 async function finish(id){
  const s=await inspect(id);
  if(s.status==='bytes_pending_metadata')await mirror(id);
  else if(s.status!=='object_present')return {status:s.status};
  return recoverCV(id,{status:async()=>inspect(id),readPrivateObject:async path=>{if(path!=='companies/'+id+'.pdf')throw Error('invalid path');return readBytes(id);},finalize:async()=>db("SELECT public.cga_cv_finalize_upload_review(:'id'::uuid);",{id})});
 }
 function send(res,code,body,type='application/json'){
  res.writeHead(code,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'"});
  res.end(type==='application/json'?JSON.stringify(body):body);
 }
 const server=createServer(async(req,res)=>{
  if(req.headers.host!==new URL(origin).host)return send(res,403,{status:'forbidden'});
  if(!req.headers.cookie?.split(/;\s*/).includes(cookie))return send(res,401,{status:'unauthorized'});
  if(req.method!=='GET'&&req.headers.origin!==origin)return send(res,403,{status:'forbidden'});
  let id,locked=false;
  try{
   const path=new URL(req.url,origin).pathname;
   if(req.method==='GET'&&path==='/')return send(res,200,html,'text/html; charset=utf-8');
   if(req.method==='GET'&&path==='/review.js')return send(res,200,js,'text/javascript; charset=utf-8');
   if(req.method==='GET'&&path==='/api/intents'){
    const rows=JSON.parse(db("SELECT coalesce(jsonb_agg(x),'[]'::jsonb) FROM (SELECT id,original_filename,created_at FROM public.cga_cv_upload_intents_review WHERE actor_id=auth.uid() ORDER BY created_at DESC LIMIT 100) x;"));
    return send(res,200,rows);
   }
   if(req.method==='POST'&&path==='/api/intents'){
    if(!req.headers['content-type']?.startsWith('application/json'))return send(res,415,{status:'invalid_type'});
    const m=JSON.parse((await bounded(req,8192)).toString('utf8'));
    if(typeof m.id!=='string'||!uuid.test(m.id)||!Number.isInteger(m.byte_size)||m.byte_size<1024||m.byte_size>MAX||typeof m.sha256!=='string'||!/^[0-9a-f]{64}$/.test(m.sha256)||!(typeof m.make_main==='boolean'||['replace','no','if_missing'].includes(m.make_main))||typeof m.ruc!=='string'||!m.ruc||m.ruc.length>64||typeof m.company_name!=='string'||typeof m.role_name!=='string'||typeof m.original_filename!=='string'||(m.lead_id!=null&&(typeof m.lead_id!=='string'||!uuid.test(m.lead_id)))||(m.expected_document_id!=null&&(typeof m.expected_document_id!=='string'||!uuid.test(m.expected_document_id)))||(m.application_status!=null&&!['preparado','postulado','en_proceso','finalizado'].includes(m.application_status))||(m.expires_at!=null&&(typeof m.expires_at!=='string'||!Number.isFinite(Date.parse(m.expires_at)))))return send(res,400,{status:'invalid_intent'});
    const result=db("SELECT public.cga_cv_begin_upload_review(:'id'::uuid,:'ruc',:'company',:'role',:'filename',:'main',nullif(:'expiry','')::timestamptz,nullif(:'lead','')::uuid,:'size'::integer,:'sha',:'application',nullif(:'expected','')::uuid);",{id:m.id,ruc:m.ruc,company:m.company_name,role:m.role_name,filename:m.original_filename,main:typeof m.make_main==='boolean'?(m.make_main?'replace':'no'):m.make_main,expiry:m.expires_at??'',lead:m.lead_id??'',size:m.byte_size,sha:m.sha256,application:m.application_status??'preparado',expected:m.expected_document_id??''});
    return send(res,200,{id:result,status:'reserved'});
   }
   const route=path.match(/^\/api\/intents\/([0-9a-f-]+)(?:\/(upload|recover))?$/);
   if(!route||!uuid.test(route[1]))return send(res,404,{status:'not_found'});
   id=route[1];const action=route[2];
   if(req.method==='GET'&&!action)return send(res,200,await inspect(id));
   if(!((req.method==='PUT'&&action==='upload')||(req.method==='POST'&&action==='recover')))return send(res,405,{status:'not_allowed'});
   if(busy.has(id)||busy.size>=2)return send(res,409,{status:'busy'});
   busy.add(id);locked=true;
   if(action==='recover')return send(res,200,await finish(id));
   if(req.headers['content-type']!=='application/pdf')return send(res,415,{status:'invalid_type'});
   const s=await inspect(id);
   if(s.status!=='object_missing')return send(res,409,{status:s.status});
   const bytes=await bounded(req,s.byte_size);
   if(!verifyPDF(bytes,s))return send(res,422,{status:'content_mismatch'});
   const tmp=join(dir,randomUUID()+'.tmp');let f;
   try{f=await open(tmp,'wx',0o600);await f.writeFile(bytes);await f.sync();await f.close();f=null;await link(tmp,pathFor(id));}
   finally{await f?.close();await unlink(tmp).catch(()=>{});}
   // QA-specific metadata mirror; real Storage API performs this step itself.
   await mirror(id);
   return send(res,200,await finish(id));
  }catch(e){if(!res.headersSent)send(res,e.status||503,{status:e.status===413?'too_large':'unknown'});}
  finally{if(locked)busy.delete(id);}
 });
 server.requestTimeout=20000;server.headersTimeout=5000;
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 origin='http://127.0.0.1:'+server.address().port;
 return {origin,cookie,dir,close:async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(dir,{recursive:true,force:true});}};
}
