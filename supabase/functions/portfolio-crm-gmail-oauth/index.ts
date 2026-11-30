import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.0";

// Isolated OAuth QA. No mailbox import, storage, or production mail mutations.
// Gateway JWT must be disabled ONLY for this callback; POST validates admin JWT.
const env=(k:string)=>Deno.env.get(k)||"";
const SCOPE="https://www.googleapis.com/auth/gmail.readonly";
const ORIGINS=new Set(["https://christianarleo.com","https://www.christianarleo.com"]);
const EXPECTED_REDIRECT="https://gprhevdotoykofrxbufv.supabase.co/functions/v1/portfolio-crm-gmail-oauth";
const enc=new TextEncoder(), dec=new TextDecoder();
const b64=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const un64=(s:string)=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(s.length/4)*4,"=")),c=>c.charCodeAt(0));
const random=(n:number)=>crypto.getRandomValues(new Uint8Array(n));
const db=createClient(env("SUPABASE_URL"),env("SUPABASE_SERVICE_ROLE_KEY"),{auth:{persistSession:false,autoRefreshToken:false}});
async function stateKey(){
 const base=await crypto.subtle.importKey("raw",enc.encode(env("CGA_GMAIL_CLIENT_SECRET")),"HKDF",false,["deriveKey"]);
 return crypto.subtle.deriveKey({name:"HKDF",hash:"SHA-256",salt:enc.encode(EXPECTED_REDIRECT),info:enc.encode("cga-gmail-oauth-qa-state-v3-forward")},base,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}
type State={actor:string;email:string;verifier:string;exp:number};
async function seal(s:State){
 const iv=random(12), ciphertext=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv},await stateKey(),enc.encode(JSON.stringify(s))));
 return b64(iv)+"."+b64(ciphertext);
}
async function open(s:string):Promise<State>{
 if(s.length>2000||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(s))throw Error("state");
 const [a,b]=s.split("."),iv=un64(a);
 if(iv.length!==12)throw Error("state");
 const obj=JSON.parse(dec.decode(await crypto.subtle.decrypt({name:"AES-GCM",iv},await stateKey(),un64(b))));
 if(typeof obj.exp!=="number"||obj.exp<Date.now()||obj.exp>Date.now()+600000||typeof obj.actor!=="string"||typeof obj.email!=="string"||typeof obj.verifier!=="string"||!/^[A-Za-z0-9_-]{43}$/.test(obj.verifier))throw Error("state");
 return obj;
}
async function admin(id:string,email?:string){
 const row=await db.from("portfolio_cv_admins").select("approved_email").eq("user_id",id).maybeSingle();
 return !row.error&&typeof row.data?.approved_email==="string"&&(!email||row.data.approved_email.toLowerCase()===email.toLowerCase());
}
async function token(form:Record<string,string>){
 const r=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({...form,client_id:env("CGA_GMAIL_CLIENT_ID"),client_secret:env("CGA_GMAIL_CLIENT_SECRET")}),redirect:"error",signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error("token_exchange");
 return await r.json();
}
async function revoke(value:string){
 try{const r=await fetch("https://oauth2.googleapis.com/revoke",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({token:value}),redirect:"error",signal:AbortSignal.timeout(10000)});return r.ok;}catch{return false;}
}

// Fixed synthetic fixture only; no user-supplied query or message ID.
const FIXTURE="CGA-MAIL-QA-047-RECEIVED";
const FIXTURE_NAME="CGA-MAIL-QA-045.txt";
const FIXTURE_SHA="6b740c2d8fa50310f362d8135657d4bcbfd94f33dd8b667a973163963dad7247";
async function gmailGet(path:string,access:string,limit=131072){
 const r=await fetch("https://gmail.googleapis.com/gmail/v1/users/me/"+path,{headers:{Authorization:"Bearer "+access},redirect:"error",signal:AbortSignal.timeout(10000)});
 if(!r.ok||!r.body)throw Error("gmail_read");
 const reader=r.body.getReader();const chunks:Uint8Array[]=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>limit){await reader.cancel();throw Error("response_limit");}chunks.push(value);}}finally{reader.releaseLock();}
 const data=new Uint8Array(size);let offset=0;for(const c of chunks){data.set(c,offset);offset+=c.length;}
 return JSON.parse(dec.decode(data));
}
const validId=(x:unknown):x is string=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,512}$/.test(x);
async function fixtureProbe(access:string,expectedEmail:string){
 const query=new URLSearchParams({q:'in:inbox -in:sent from:hola@christianarleo.com subject:"'+FIXTURE+'" newer_than:2d',maxResults:"2",fields:"messages(id,threadId),nextPageToken"});
 const list=await gmailGet("messages?"+query,access,4096);
 if(!Array.isArray(list.messages)||!list.messages.length)return "fixture_missing";
 if(list.messages.length!==1||list.nextPageToken)return "fixture_ambiguous";
 const id=list.messages[0].id;if(!validId(id))return "fixture_invalid";
 const params=new URLSearchParams({format:"metadata",fields:"id,threadId,labelIds,payload(headers)",metadataHeaders:"Subject"});params.append("metadataHeaders","To");params.append("metadataHeaders","From");
 const m=await gmailGet("messages/"+id+"?"+params,access,8192);
 const hdr=(name:string)=>m.payload?.headers?.filter((h:any)=>String(h.name).toLowerCase()===name).map((h:any)=>h.value)||[];
 const to=hdr("to"),from=hdr("from");
 const mailbox=(v:unknown)=>typeof v==="string"?(v.trim().match(/<([^<>]+)>$/)?.[1]||v.trim()).toLowerCase():"";
 if(m.id!==id||!validId(m.threadId)||!m.labelIds?.includes("INBOX")||m.labelIds?.some((x:string)=>["SPAM","TRASH","SENT"].includes(x))||hdr("subject").length!==1||hdr("subject")[0]!==FIXTURE||to.length!==1||mailbox(to[0])!==expectedEmail||from.length!==1||mailbox(from[0])!=="hola@christianarleo.com")return "fixture_invalid";
 // Fetch MIME structure for the one exact fixture. No content exposed or saved.
 const msg=await gmailGet("messages/"+id+"?format=full",access);
 if(msg.id!==id||msg.threadId!==m.threadId||!msg.labelIds?.includes("INBOX")||msg.labelIds?.some((x:string)=>["SPAM","TRASH","SENT"].includes(x)))return "fixture_invalid";
 let nodes=0;const files:any[]=[];
 function visit(p:any,depth:number){if(!p||depth>8||++nodes>64)throw Error("mime_limit");if(p.filename)files.push(p);for(const child of p.parts||[])visit(child,depth+1);}
 visit(msg.payload,0);
 if(files.length!==1)return "fixture_attachment_invalid";
 const part=files[0];if(part.filename!==FIXTURE_NAME||!["text/plain","application/octet-stream"].includes(part.mimeType)||part.body?.size!==60)return "fixture_attachment_invalid";
 let encoded=part.body.data;
 if(validId(part.body.attachmentId)){
  const a=await gmailGet("messages/"+id+"/attachments/"+part.body.attachmentId,access,4096);
  if(a.size!==60)return "fixture_attachment_invalid";encoded=a.data;
 }
 if(typeof encoded!=="string"||encoded.length>128||!/^[A-Za-z0-9_-]+={0,2}$/.test(encoded))return "fixture_attachment_invalid";
 const bytes=un64(encoded);
 if(bytes.length!==60)return "fixture_attachment_invalid";
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
 if(hash!==FIXTURE_SHA)return "fixture_hash_mismatch";
 return "fixture_pass";
}

Deno.serve(async req=>{
 const origin=req.headers.get("origin")||"";
 const headers:Record<string,string>={"Cache-Control":"no-store","Referrer-Policy":"no-referrer","Content-Security-Policy":"default-src 'none'; frame-ancestors 'none'","X-Content-Type-Options":"nosniff","Content-Type":"application/json","Vary":"Origin"};
 if(ORIGINS.has(origin)){headers["Access-Control-Allow-Origin"]=origin;headers["Access-Control-Allow-Headers"]="authorization, apikey, x-client-info, content-type";headers["Access-Control-Allow-Methods"]="POST, OPTIONS";}
 const reply=(status:number,data:object)=>new Response(JSON.stringify(data),{status,headers});
 if(req.method==="OPTIONS")return new Response(null,{status:ORIGINS.has(origin)?204:403,headers});
 if(env("CGA_GMAIL_OAUTH_QA_ENABLED")!=="true"||!env("CGA_GMAIL_CLIENT_ID")||!env("CGA_GMAIL_CLIENT_SECRET")||env("CGA_GMAIL_REDIRECT_URI")!==EXPECTED_REDIRECT)return reply(503,{status:"qa_disabled_or_unconfigured"});
 if(req.method==="POST"){
  if(!ORIGINS.has(origin))return reply(403,{status:"forbidden"});
  const jwt=req.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if(!jwt)return reply(401,{status:"unauthorized"});
  try{
   const {data:{user},error}=await db.auth.getUser(jwt);
   if(error||!user?.email||!await admin(user.id,user.email))return reply(403,{status:"forbidden"});
   const raw=await req.text();if(raw.length>512)return reply(413,{status:"invalid"});
   const input=JSON.parse(raw);const email=String(input.email||"").trim().toLowerCase();
   if(!/^[a-z0-9.+_-]{1,64}@gmail\.com$/.test(email)||email!==env("CGA_MAIL_FORWARD_QA_DESTINATION").trim().toLowerCase())return reply(400,{status:"invalid_test_account"});
   const claim=await db.from("cga_mail_forward_qa_claims").select("outcome").eq("pilot","MAIL-04.7").eq("provider_email_id",env("CGA_MAIL_FORWARD_QA_EMAIL_ID")).maybeSingle();
   if(claim.error||claim.data?.outcome!=="accepted")return reply(403,{status:"forward_not_verified"});
   const verifier=b64(random(32)),challenge=b64(new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(verifier))));
   const state=await seal({actor:user.id,email,verifier,exp:Date.now()+600000});
   const auth=new URL("https://accounts.google.com/o/oauth2/v2/auth");
   auth.search=new URLSearchParams({client_id:env("CGA_GMAIL_CLIENT_ID"),redirect_uri:EXPECTED_REDIRECT,response_type:"code",scope:SCOPE,access_type:"offline",prompt:"consent",login_hint:email,state,code_challenge:challenge,code_challenge_method:"S256"}).toString();
   return reply(200,{status:"authorize",authorization_url:auth.toString()});
  }catch{return reply(400,{status:"start_failed"});}
 }
 if(req.method!=="GET")return reply(405,{status:"method"});
 const q=new URL(req.url).searchParams;
 if(q.has("error"))return reply(400,{status:"google_authorization_denied"});
 const code=q.get("code"),state=q.get("state");
 if(!code||code.length>2048||!state)return reply(400,{status:"missing_callback"});
 let s:State;
 try{s=await open(state);if(!await admin(s.actor)||s.email!==env("CGA_MAIL_FORWARD_QA_DESTINATION").trim().toLowerCase())return reply(403,{status:"forbidden"});}catch{return reply(400,{status:"invalid_or_expired_state"});}
 // OAuth codes are single-use; PKCE verifier is encrypted inside short-lived state.
 // This QA reads only the named synthetic fixture and keeps no persistent grant.
 let grant:any=null,refresh:any=null,result="qa_failed";
 let revoked=false;
 try{
  grant=await token({grant_type:"authorization_code",code,redirect_uri:EXPECTED_REDIRECT,code_verifier:s.verifier});
  if(typeof grant.access_token!=="string"||grant.scope?.trim()!==SCOPE){result="unexpected_scope";}
  else if(typeof grant.refresh_token!=="string"){result="offline_grant_missing";}
  else{
   refresh=await token({grant_type:"refresh_token",refresh_token:grant.refresh_token});
   if(typeof refresh.access_token!=="string"||(refresh.scope&&refresh.scope.trim()!==SCOPE))throw Error("refresh");
   const r=await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile",{headers:{Authorization:"Bearer "+refresh.access_token},redirect:"error",signal:AbortSignal.timeout(10000)});
   if(!r.ok){result="gmail_profile_failed";}
   else{const p=await r.json();if(typeof p.emailAddress!=="string"||p.emailAddress.toLowerCase()!==s.email){result="account_mismatch";}else{try{result=await fixtureProbe(refresh.access_token,s.email);}catch{result="fixture_read_failed";}}}
  }
 }catch{result="exchange_or_refresh_failed";}
 finally{
  const value=grant?.refresh_token||grant?.access_token;
  if(typeof value==="string")revoked=await revoke(value);
  if(typeof refresh?.access_token==="string"&&!revoked)await revoke(refresh.access_token);
  grant=null;refresh=null;
 }
 return reply(result==="fixture_pass"&&revoked?200:400,{status:result,grant_revoked:revoked,fixture_sha_verified:result==="fixture_pass",mail_imported:false,token_persisted:false,release_authorized:false});
});
