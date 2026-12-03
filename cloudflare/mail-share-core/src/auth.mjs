// Access assertions must be verified, never trust identity headers by themselves.
// Pinned public key set: reviewed overlap during rotation; no remote key fetch.
const utf8=new TextEncoder();
const decode=s=>{if(!/^[A-Za-z0-9_-]+$/.test(s)||s.length%4===1)throw Error("encoding");const raw=atob(s.replace(/-/g,"+").replace(/_/g,"/"));return Uint8Array.from(raw,c=>c.charCodeAt(0));};
const json=s=>JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(decode(s)));
export async function verifyOperator(req,env,now=Date.now()){
 try{
  if(!env.ACCESS_ISSUER||!env.ACCESS_AUD||typeof env.ACCESS_EMAIL!=="string"||!env.ACCESS_EMAIL||!env.ACCESS_JWKS)return false;
  if(env.ACCESS_JWKS.length>20000)return false;
  const issuer=new URL(env.ACCESS_ISSUER);
  if(issuer.protocol!=="https:"||!issuer.hostname.endsWith(".cloudflareaccess.com")||issuer.origin!==env.ACCESS_ISSUER)return false;
  const raw=req.headers.get("Cf-Access-Jwt-Assertion")||"";
  if(raw.length>8192)return false;
  const parts=raw.split(".");if(parts.length!==3)return false;
  const [h,p,s]=parts,head=json(h),claims=json(p),keyset=JSON.parse(env.ACCESS_JWKS);
  if(!Array.isArray(keyset.keys)||!keyset.keys.length||keyset.keys.length>4||typeof head.kid!=="string")return false;
  const candidates=keyset.keys.filter(k=>k&&k.kid===head.kid);if(candidates.length!==1)return false;
  const jwk=candidates[0];
  if(head.alg!=="RS256"||typeof head.kid!=="string"||head.kid!==jwk.kid||head.crit!==undefined||jwk.kty!=="RSA"||jwk.d!==undefined)return false;
  if(claims.iss!==env.ACCESS_ISSUER||typeof claims.sub!=="string"||!claims.sub||claims.email!==env.ACCESS_EMAIL||(env.ACCESS_SUB&&claims.sub!==env.ACCESS_SUB)||!Array.isArray(claims.aud)||!claims.aud.includes(env.ACCESS_AUD))return false;
  const t=Math.floor(now/1000);
  if(!Number.isSafeInteger(claims.exp)||claims.exp<=t||!Number.isSafeInteger(claims.iat)||claims.iat>t+30||claims.exp<=claims.iat||claims.exp-claims.iat>86400)return false;
  if(claims.nbf!==undefined&&(!Number.isSafeInteger(claims.nbf)||claims.nbf>t))return false;
  const key=await crypto.subtle.importKey("jwk",jwk,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
  return await crypto.subtle.verify("RSASSA-PKCS1-v1_5",key,decode(s),utf8.encode(h+"."+p));
 }catch{return false;}
}
