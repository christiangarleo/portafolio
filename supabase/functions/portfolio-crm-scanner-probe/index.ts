// Synthetic-only connectivity probe. No storage, database or real attachment access.
const endpoint = "https://cga-mail-scanner.onrender.com/v1/scan";
const encoder = new TextEncoder();
const digest = async (bytes: Uint8Array) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const reply = (status: number, data: object) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

async function authorized(req: Request): Promise<boolean> {
  const key = Deno.env.get("CGA_SCANNER_PROBE_TOKEN");
  if (!key || !/^[0-9a-f]{64}$/.test(key)) return false;
  const presented = req.headers.get("X-CGA-Probe-Token") ?? "";
  if (!/^[0-9a-f]{64}$/.test(presented)) return false;
  const [a,b] = await Promise.all([
    digest(encoder.encode(presented)), digest(encoder.encode(key)),
  ]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
async function readBounded(response: Response): Promise<unknown> {
  if (!response.body) throw Error("empty");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 256 * 1024) throw Error("limit");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return JSON.parse(new TextDecoder("utf-8", {fatal:true}).decode(bytes));
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return reply(405, {status:"method_not_allowed"});
  if (!(await authorized(req))) return reply(401, {status:"unauthorized"});
  const token = Deno.env.get("CGA_SCANNER_TOKEN");
  if (!token || token.length < 32) return reply(503, {status:"scanner_not_configured"});
  // The caller cannot supply a URL or attachment. Use fixed harmless fixtures.
  const fixtures = [
    {name:"control", data:encoder.encode("CGA synthetic control"), expected:"no_match", rule:null},
    {name:"eicar", data:encoder.encode("X5O!P%@AP[4" + String.fromCharCode(92) + "PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"), expected:"match", rule:"Multi_EICAR_ac8f42d6"},
  ];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 115_000);
  const started = Date.now();
  const results = [];
  try {
    for (const fixture of fixtures) {
      const start = Date.now();
      const sha = hex(await digest(fixture.data));
      const response = await fetch(endpoint, {
        method:"POST", redirect:"error", signal:controller.signal,
        headers: {Authorization:"Bearer " + token,"Content-Type":"application/octet-stream","X-Content-SHA256":sha},
        body:fixture.data,
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        return reply(502, {status:"scanner_http_error",upstream_status:response.status,case:fixture.name,results});
      }
      const value = await readBounded(response) as {status?:unknown;sha256?:unknown;version?:unknown;matches?:unknown};
      const matches = Array.isArray(value?.matches) ? value.matches : [];
      const validMatch = fixture.rule === null
        ? matches.length === 0
        : matches.some(m => m?.identifier === fixture.rule && m?.meta?.author === "Elastic Security");
      const integrity = value?.sha256 === sha;
      const pass = integrity && value?.version === "0.1.0-pilot" && value?.status === fixture.expected && validMatch;
      results.push({test:fixture.name,pass,integrity,elapsed_ms:Date.now()-start});
      if (!pass) return reply(502,{status:"unexpected_scanner_result",results});
    }
    return reply(200,{status:"pass",results,elapsed_ms:Date.now()-started,mode:"synthetic_only"});
  } catch {
    return reply(502,{status:controller.signal.aborted?"scanner_timeout":"scanner_unavailable",results});
  } finally {clearTimeout(timer);}
});
