// Conservative server-only projection of evidence-backed CV requests.
// Never publish names, emails, IPs, source lead IDs, or unverifiable legacy traffic.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function buildVerifiedCvNotice({leadId,kind,createdAt,security,isQa=false},options={}) {
  if (kind!=="solicitud_cv" || security!=="verified" || isQa) return null;
  if(typeof leadId!=="string" || !UUID.test(leadId)) return null;
  const time=Date.parse(createdAt);
  const now=options.now ?? Date.now();
  if(!Number.isFinite(time) || time>now || time<now-86400000)return null;
  // Stable, non-reversible projection ID for idempotent insert without leaking source UUID.
  const input=new TextEncoder().encode("cga-verified-cv-request-v1:"+leadId.toLowerCase());
  const digest=new Uint8Array(await (options.subtle ?? crypto.subtle).digest("SHA-256",input));
  const hex=Array.from(digest.slice(0,16),v=>v.toString(16).padStart(2,"0")).join("");
  const id=[hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20,32)].join("-");
  return {id,type:"cv_requested",occurred_at:new Date(Math.floor(time/3600000)*3600000).toISOString(),verified:true};
}
