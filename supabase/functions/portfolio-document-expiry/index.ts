import { createClient } from "npm:@supabase/supabase-js@2.57.0";
import { createCleanup } from "./cleanup.mjs";
const db=createClient(Deno.env.get("SUPABASE_URL")||"",Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"",{auth:{persistSession:false}});
const clean=createCleanup({db,bridgeKey:Deno.env.get("CGA_SHARE_BRIDGE_KEY")});
const out=(status:number,body:unknown)=>Response.json(body,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
Deno.serve(async req=>{
 if(req.method!=="POST"||req.headers.has("Origin"))return out(403,{status:"denied"});
 const nonce=req.headers.get("X-CGA-Cleanup-Nonce");
 if(!nonce||!/^[a-f0-9]{64}$/.test(nonce))return out(403,{status:"denied"});
 try{const r=await clean(nonce);return out(r.status,r.body);}catch{return out(503,{status:"retry"});}
});
