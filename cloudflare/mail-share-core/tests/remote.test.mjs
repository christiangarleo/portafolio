import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash,webcrypto} from "node:crypto";
import {fixture,sizes} from "../remote/fixture.mjs";
import worker,{RemoteVault} from "../remote/index.mjs";
if(!globalThis.crypto)globalThis.crypto=webcrypto;
class Store{
 data=new Map();alarmAt=null;queue=Promise.resolve();
 async get(k){return structuredClone(this.data.get(k));}async put(k,v){this.data.set(k,structuredClone(v));}async delete(k){this.data.delete(k);}async setAlarm(t){this.alarmAt=t;}
 transaction(fn){const p=this.queue.then(async()=>{const old=structuredClone(this.data);try{return await fn(this);}catch(e){this.data=old;throw e;}});this.queue=p.catch(()=>{});return p;}
}
const secret="synthetic-only-test-secret-123456789012345";
function harness(){const env={QA_ENABLED:"true",QA_SECRET:secret};const storage=new Store(),vault=new RemoteVault({storage},env);env.REMOTE_VAULT={idFromName:n=>n,get:()=>vault};const call=(path,o={},auth=secret)=>worker.fetch(new Request("https://qa.example"+path,{method:"POST",headers:{Authorization:"Bearer "+auth,"Content-Type":"application/json"},body:JSON.stringify(o)}),env);return {env,storage,vault,call};}
test("synthetic fixtures exact size and expected SHA-256",()=>{for(const size of sizes){const {bytes,expected}=fixture(size);assert.equal(bytes.length,size);assert.equal(createHash("sha256").update(bytes).digest("hex"),expected);}});
test("remote gates, synthetic-only body, one slot, full roundtrip, revoke",async()=>{const h=harness();assert.equal((await h.call("/qa/status",{},"bad")).status,403);h.env.QA_ENABLED="false";assert.equal((await h.call("/qa/status")).status,403);h.env.QA_ENABLED="true";assert.equal((await h.call("/qa/create",{size:1024,file:"no"})).status,400);assert.equal((await h.call("/qa/create",{size:2})).status,400);
 for(const size of sizes){const r=await h.call("/qa/create",{size});assert.equal(r.status,201);const d=await r.json();assert.equal((await h.call("/qa/create",{size})).status,429);const b=await h.call("/qa/redeem",{token:d.token,slug:d.slug});assert.equal(b.status,200);assert.equal(createHash("sha256").update(Buffer.from(await b.arrayBuffer())).digest("hex"),d.sha256);assert.equal((await h.call("/qa/revoke",{id:d.id})).status,200);assert.equal((await h.call("/qa/redeem",{token:d.token,slug:d.slug})).status,404);}
 const d=await (await h.call("/qa/create",{size:1024})).json();assert.ok(h.storage.alarmAt);await h.vault.alarm();assert.equal((await h.call("/qa/redeem",{token:d.token,slug:d.slug})).status,404);assert.equal((await h.call("/qa/create",{size:1024})).status,429);assert.deepEqual((await (await h.call("/qa/status")).json()).items,[]);
});
test("expired session cannot issue again; cleanup occurs even disabled via alarm",async()=>{const h=harness();await h.call("/qa/create",{size:1024});const s=await h.storage.get("remote_qa_session");s.deadline=Date.now()-1;await h.storage.put("remote_qa_session",s);h.env.QA_ENABLED="false";await h.vault.alarm();h.env.QA_ENABLED="true";assert.equal((await h.call("/qa/create",{size:1024})).status,410);assert.deepEqual((await (await h.call("/qa/status")).json()).items,[]);});
