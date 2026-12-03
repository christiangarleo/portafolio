// Single operator; high entropy capability key, no third-party identity provider.
const enc=new TextEncoder(),hex=b=>Array.from(b,x=>x.toString(16).padStart(2,"0")).join("");
export const ttl=15*60*1000, cookieName="__Host-cga_share";
export const keyOk=k=>typeof k==="string"&&/^[a-f0-9]{64}$/.test(k);
export const digest=async v=>hex(new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(v))));
export const newSession=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
export function equal(a,b){if(!keyOk(a)||!keyOk(b))return false;let diff=0;for(let i=0;i<64;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;}
export async function validKey(input,env){return keyOk(input)&&keyOk(env.ADMIN_KEY)&&equal(await digest(input),await digest(env.ADMIN_KEY));}
export function readCookie(req){const raw=req.headers.get("Cookie")||"";if(raw.length>4096)return null;const matches=raw.split(";").map(s=>s.trim()).filter(s=>s.startsWith(cookieName+"="));if(matches.length!==1)return null;const val=matches[0].slice(cookieName.length+1);return keyOk(val)?val:null;}
export function cookie(value="",clear=false){return cookieName+"="+value+"; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age="+(clear?0:ttl/1000);}
export async function verifyOperator(req,env,storage,now=Date.now()){
 const token=readCookie(req);if(!token||!keyOk(env.ADMIN_KEY))return false;
 const session=await storage.get("admin_session");if(!session||!Number.isSafeInteger(session.expires)||session.expires<=now)return false;
 return equal(session.hash,await digest(token))&&equal(session.keyHash,await digest(env.ADMIN_KEY));
}
