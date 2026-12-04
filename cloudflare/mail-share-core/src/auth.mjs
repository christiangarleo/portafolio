// Single operator. ADMIN_KEY remains a high-entropy internal secret; ADMIN_PASSWORD is optional.
const enc=new TextEncoder(),hex=b=>Array.from(b,x=>x.toString(16).padStart(2,"0")).join("");
export const ttl=24*60*60*1000, cookieName="__Host-cga_share";
export const keyOk=k=>typeof k==="string"&&k.length===64&&/^[a-f0-9]{64}$/.test(k);
export const passwordOk=p=>typeof p==="string"&&p.length>=2&&p.length<=12&&/^[!-~]+$/.test(p)&&!/[\r\n]/.test(p)&&/[A-Z]/.test(p)&&/[^A-Za-z0-9]/.test(p);
export const passwordMode=env=>env.ADMIN_PASSWORD!==undefined;
export const credentialOk=env=>keyOk(env.ADMIN_KEY)&&(!passwordMode(env)||passwordOk(env.ADMIN_PASSWORD));
export const digest=async v=>hex(new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(v))));
export const newSession=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
export function equal(a,b){if(!keyOk(a)||!keyOk(b))return false;let diff=0;for(let i=0;i<64;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;}
export async function validKey(input,env){
 if(!credentialOk(env))return false;
 const short=passwordMode(env),secret=short?env.ADMIN_PASSWORD:env.ADMIN_KEY;
 if(!(short?passwordOk(input):keyOk(input)))return false;
 return equal(await digest(input),await digest(secret));
}
// Fingerprint includes the existing high-entropy secret; never persist a bare short-password hash.
export async function credentialTag(env){
 if(!passwordMode(env))return digest(env.ADMIN_KEY);
 const pepper=await crypto.subtle.importKey("raw",enc.encode(env.ADMIN_KEY),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 return hex(new Uint8Array(await crypto.subtle.sign("HMAC",pepper,enc.encode("cga-share-password-v1:"+env.ADMIN_PASSWORD))));
}
export function readCookie(req){const raw=req.headers.get("Cookie")||"";if(raw.length>4096)return null;const matches=raw.split(";").map(s=>s.trim()).filter(s=>s.startsWith(cookieName+"="));if(matches.length!==1)return null;const val=matches[0].slice(cookieName.length+1);return keyOk(val)?val:null;}
export function cookie(value="",clear=false){return cookieName+"="+value+"; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age="+(clear?0:ttl/1000);}
export async function verifyOperator(req,env,storage,now=Date.now()){
 const token=readCookie(req);if(!token||!credentialOk(env))return false;
 const session=await storage.get("admin_session");if(!session||!Number.isSafeInteger(session.expires)||session.expires<=now)return false;
 return equal(session.hash,await digest(token))&&equal(session.keyHash,await credentialTag(env));
}
