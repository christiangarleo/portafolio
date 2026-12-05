// Only a claimed, expired catalogue file may reach this pipeline. No user path input.
const uuid=v=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
const hex=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const exact=(o,keys)=>o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const origin="https://compartir.christianarleo.com";
export function createCleanup({db,bridgeKey,fetcher=fetch}){
 return async nonce=>{
  if(!hex(bridgeKey)||!hex(nonce))return {status:403,body:{status:"denied"}};
  const claim=await db.rpc("cga_claim_expired_files",{p_nonce:nonce});
  if(claim.error)return {status:403,body:{status:"denied"}};
  if(!Array.isArray(claim.data)||claim.data.length>3||!claim.data.every(j=>exact(j,["file_id","owner_id","lease_id"])&&uuid(j.file_id)&&uuid(j.owner_id)&&uuid(j.lease_id)))return {status:503,body:{status:"invalid_claim"}};
  let completed=0,deferred=0;
  for(const j of claim.data){
   try{
    // A retry may observe an already-revoked grant. That is a valid result.
    const r=await fetcher(origin+"/api/bridge/revoke-file",{method:"POST",headers:{"Content-Type":"application/json","X-CGA-Bridge-Key":bridgeKey},body:JSON.stringify({owner:j.owner_id,file_id:j.file_id}),redirect:"error",signal:AbortSignal.timeout(12000)});
    if(r.status!==200||r.redirected)throw Error("revoke");
    const body=await r.json();if(body.status!=="revoked"||!Number.isInteger(body.count)||body.count<0||body.count>20)throw Error("revoke");
    // The SQL completion RPC independently confirms the object is absent.
    const result=await db.storage.from("cga-mail-files").remove([j.owner_id+"/"+j.file_id]);
    if(result.error)throw Error("storage");
    const finish=await db.rpc("cga_finish_expired_file",{p_file:j.file_id,p_lease:j.lease_id});
    if(finish.error||finish.data!==true)throw Error("finish");
    completed++;
   }catch{deferred++;}
  }
  return {status:deferred?503:200,body:{status:deferred?"retry":"ok",completed,deferred}};
 };
}
