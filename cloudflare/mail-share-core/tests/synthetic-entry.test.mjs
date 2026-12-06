import {test} from "node:test";
import assert from "node:assert/strict";
import qa,{ShareVault} from "../src/synthetic-entry.mjs";
test("QA wrapper pins synthetic mode regardless of env",async()=>{
 const env={SHARE_ENABLED:"true",SHARE_MODE:"own",SHARE_ORIGIN:"https://qa.example",ADMIN_KEY:"a".repeat(64)};
 const instance=new ShareVault({storage:{}},env);assert.equal(instance.env.SHARE_MODE,"synthetic");
 const seen=[];env.SHARE_VAULT={idFromName:n=>n,get:()=>({fetch:async r=>{seen.push(new URL(r.url).pathname);return Response.json({status:"ok"});}})};
 const req=new Request("https://qa.example/api/redeem",{method:"POST",headers:{Origin:"https://qa.example","Content-Type":"application/json"},body:"{}"});
 assert.equal((await qa.fetch(req,env)).status,404);assert.deepEqual(seen,[]);
 const valid=new Request("https://qa.example/api/redeem",{method:"POST",headers:{Origin:"https://qa.example","Content-Type":"application/json"},body:JSON.stringify({token:"a".repeat(64),slug:"qa-1"})});
 assert.equal((await qa.fetch(valid,env)).status,200);assert.deepEqual(seen,["/api/redeem"]);
});
