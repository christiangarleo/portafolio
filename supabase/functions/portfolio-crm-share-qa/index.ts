import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.57.0";
// MAIL-05.3: synthetic-only, no access to Gmail, Resend, or real document buckets.
const env=(k:string)=>Deno.env.get(k)||"";
const origin="https://gprhevdotoykofrxbufv.supabase.co",bucketId="cga-mail-share-qa";
const fixture=Uint8Array.from(atob("JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC9LaWRzIFszIDAgUl0gL0NvdW50IDEgPj4KZW5kb2JqCjMgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCA0MDAgMTYwXSAvUmVzb3VyY2VzIDw8IC9Gb250IDw8IC9GMSA0IDAgUiA+PiA+PiAvQ29udGVudHMgNSAwIFIgPj4KZW5kb2JqCjQgMCBvYmoKPDwgL1R5cGUgL0ZvbnQgL1N1YnR5cGUgL1R5cGUxIC9CYXNlRm9udCAvSGVsdmV0aWNhID4+CmVuZG9iago1IDAgb2JqCjw8IC9MZW5ndGggNjAgPj4Kc3RyZWFtCkJUIC9GMSAyMCBUZiAzNiAxMDAgVGQgKENHQSBNQUlMIDA1LjMgLSBTWU5USEVUSUMgUUEpIFRqIEVUCmVuZHN0cmVhbQplbmRvYmoKeHJlZgowIDYKMDAwMDAwMDAwMCA2NTUzNSBmIAowMDAwMDAwMDA5IDAwMDAwIG4gCjAwMDAwMDAwNTggMDAwMDAgbiAKMDAwMDAwMDExNSAwMDAwMCBuIAowMDAwMDAwMjQxIDAwMDAwIG4gCjAwMDAwMDAzMTEgMDAwMDAgbiAKdHJhaWxlcgo8PCAvU2l6ZSA2IC9Sb290IDEgMCBSID4+CnN0YXJ0eHJlZgo0MjAKJSVFT0YK"),c=>c.charCodeAt(0));
const expected="911f89ed76c92f76995e49ba31b5649d52483a01f97ccaf022bd9a8e6bd9c628";
const filename="CGA-MAIL-05.3-QA.pdf";
const sha=async(b:Uint8Array)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",b)),x=>x.toString(16).padStart(2,"0")).join("");
const reply=(code:number,value:object)=>new Response(JSON.stringify(value),{status:code,headers:{"Content-Type":"application/json","Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});
async function authorized(req:Request){
 const token=env("CGA_MAIL_SHARE_QA_TEST_TOKEN"),given=req.headers.get("x-cga-qa-token")||"";
 if(token.length<32||token.length>256||given.length<32||given.length>256)return false;
 const enc=new TextEncoder(),key=await crypto.subtle.importKey("raw",enc.encode(token),{name:"HMAC",hash:"SHA-256"},false,["sign","verify"]);
 const msg=enc.encode("CGA-MAIL-05.3");
 const other=await crypto.subtle.importKey("raw",enc.encode(given),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 return crypto.subtle.verify("HMAC",key,await crypto.subtle.sign("HMAC",other,msg),msg);
}
async function readBounded(response:Response,max:number){
 if(!response.body)throw Error("body");
 const reader=response.body.getReader(),chunks:Uint8Array[]=[];let n=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>max){await reader.cancel();throw Error("size");}chunks.push(value);}}finally{reader.releaseLock();}
 const bytes=new Uint8Array(n);let off=0;for(const c of chunks){bytes.set(c,off);off+=c.length;}return bytes;
}
async function blocked(url:string,headers:Record<string,string>={}){
 const r=await fetch(url,{headers,redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000)});
 await r.body?.cancel();
 return [400,401,403,404,410].includes(r.status);
}
Deno.serve(async req=>{
 if(req.method!=="POST")return reply(405,{status:"method"});
 if(!await authorized(req))return reply(403,{status:"forbidden"});
 let input;
 try{input=JSON.parse(new TextDecoder().decode(await readBounded(new Response(req.body),256)));}catch{return reply(400,{status:"invalid"});}
 if(input?.action!=="run"||Object.keys(input).length!==1)return reply(400,{status:"invalid"});
 if(env("SUPABASE_URL")!==origin||!env("SUPABASE_SERVICE_ROLE_KEY"))return reply(503,{status:"configuration"});
 const db=createClient(origin,env("SUPABASE_SERVICE_ROLE_KEY"),{auth:{persistSession:false,autoRefreshToken:false}});
 const path="synthetic/"+crypto.randomUUID()+".pdf",store=db.storage.from(bucketId);
 const checks={fixture_sha_verified:false,private_bucket:false,anonymous_blocked:false,signed_sha_verified:false,download_filename_verified:false,expired_link_blocked:false,removed_link_blocked:false,cleanup_verified:false};
 let stage="fixture",attemptedUpload=false,removalConfirmed=false,failure=false;
 const signed=async(seconds:number)=>{
  const r=await store.createSignedUrl(path,seconds,{download:filename});
  if(r.error||!r.data?.signedUrl)throw Error("sign");
  const u=new URL(r.data.signedUrl);
  if(u.origin!==origin||u.pathname!=="/storage/v1/object/sign/"+bucketId+"/"+path||!u.searchParams.has("token"))throw Error("signed_origin");
  return u.href;
 };
 try{
  if(fixture.length!==603||await sha(fixture)!==expected)throw Error("fixture");
  checks.fixture_sha_verified=true;
  stage="bucket";
  const prior=await db.storage.getBucket(bucketId);
  if(prior.error){
   const created=await db.storage.createBucket(bucketId,{public:false,allowedMimeTypes:["application/pdf"],fileSizeLimit:4096});
   if(created.error)throw Error("create_bucket");
  }
  const b=await db.storage.getBucket(bucketId);
  if(b.error||!b.data||b.data.id!==bucketId||b.data.public!==false||Number(b.data.file_size_limit)!==4096||b.data.allowed_mime_types?.length!==1||b.data.allowed_mime_types[0]!=="application/pdf")throw Error("bucket_config");
  checks.private_bucket=true;
  stage="upload";attemptedUpload=true;
  const up=await store.upload(path,new Blob([fixture],{type:"application/pdf"}),{contentType:"application/pdf",cacheControl:"0",upsert:false});
  if(up.error)throw Error("upload");
  stage="anonymous";
  const publishable="sb_publishable_vTBBhrnC-kevNf9AJeZiyw_zGG4AB_I";
  checks.anonymous_blocked=await blocked(origin+"/storage/v1/object/public/"+bucketId+"/"+path,{apikey:publishable})&&await blocked(origin+"/storage/v1/object/authenticated/"+bucketId+"/"+path,{apikey:publishable});
  if(!checks.anonymous_blocked)throw Error("anonymous");
  stage="signed_download";
  const link=await signed(30),r=await fetch(link,{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000)});
  if(!r.ok)throw Error("download");
  checks.download_filename_verified=(r.headers.get("content-disposition")||"").toLowerCase().includes("attachment")&&(r.headers.get("content-disposition")||"").includes(filename);
  const bytes=await readBounded(r,4096);checks.signed_sha_verified=bytes.length===603&&await sha(bytes)===expected;
  if(!checks.signed_sha_verified||!checks.download_filename_verified)throw Error("signed_integrity");
  stage="expiry";
  const expired=await signed(1);await new Promise(resolve=>setTimeout(resolve,3000));
  checks.expired_link_blocked=await blocked(expired);
  if(!checks.expired_link_blocked)throw Error("expiry");
  stage="removal";
  const unused=await signed(30),removed=await store.remove([path]);if(removed.error)throw Error("remove");
  removalConfirmed=true;
  checks.removed_link_blocked=await blocked(unused);
  if(!checks.removed_link_blocked)throw Error("removed_link");
 }catch{failure=true;}
 finally{
  if(attemptedUpload){
   try{
    if(!removalConfirmed){const removed=await store.remove([path]);removalConfirmed=!removed.error;}
    const listing=await store.list("synthetic",{search:path.split("/")[1],limit:10});
    checks.cleanup_verified=removalConfirmed&&!listing.error&&!listing.data?.some(x=>x.name===path.split("/")[1]);
   }catch{}
  }
 }
 const pass=!failure&&Object.values(checks).every(Boolean);
 return reply(pass?200:503,{status:pass?"storage_qa_pass":"storage_qa_failed",stage:pass?"complete":stage,synthetic_only:true,bytes:603,checks,release_authorized:false,production_changed:false});
});
