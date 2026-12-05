// Synthetic fixture adapter for real Edge runtime validation. No database client,
// production environment, network, Storage, or mail access.
export const owner="00000000-0000-4000-8000-000000000001";
export const file="00000000-0000-4000-8000-000000000021";
export const assignment="00000000-0000-4000-8000-000000000031";
export const lead="00000000-0000-4000-8000-000000000041";
const email="qa@example.invalid",company="QA-A",digest="a".repeat(64);
const env:Record<string,string>={PORTFOLIO_REQUEST_HISTORY_SECRET:"synthetic-history-key-not-used-in-production-0001",RESEND_API_KEY:"synthetic-not-a-real-key",TURNSTILE_SECRET_KEY:"synthetic-not-a-real-key"};
export const qaEnv=(n:string)=>env[n];
const history={id:lead,email,ruc:company,kind:"in_house",company_name:"QA Company",position_or_project:"QA role",created_at:"2026-01-01T00:00:00Z",status:"nuevo",decision_status:"pendiente",observations:"synthetic",intake_data:{dedication:"full_time",work_mode:"remoto"}};
const fileRow={id:file,user_id:owner,name:"qa.pdf",mime:"application/pdf",sha:digest,scan_sha:digest,scan_status:"clean",library_kind:"general"};
const hashes:Record<string,string>={};
for(const c of ["a","b","c","d"])hashes[c]=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(c.repeat(64)))),x=>x.toString(16).padStart(2,"0")).join("");
export const qaDb={
 async rpc(name:string,args:Record<string,unknown>){
  if(name==="resolve_portfolio_request_publication"){
   const rows=args.p_hash===hashes.a&&args.p_ruc===company?[{id:assignment,company_name:"QA Company",role_name:"QA role",portal_expires_at:new Date(Date.now()+60000).toISOString(),storage_path:null,original_filename:"qa.pdf",library_file_id:file}]:[];
   return {data:rows,error:null};
  }
  if(name==="reserve_portfolio_history_email")return {data:false,error:null};
  throw Error("Unexpected fixture RPC");
 },
 from(table:string){
  if(!["portfolio_cv_leads","portfolio_crm_files"].includes(table))throw Error("Unexpected fixture table");
  const filters:Record<string,unknown>={};let inserted:Record<string,unknown>|null=null;let count=false;
  const rows=()=>{
   if(inserted)return [{...inserted,id:lead,created_at:history.created_at}];
   return (table==="portfolio_cv_leads"?[history]:[fileRow]).filter(x=>Object.entries(filters).every(([k,v])=>(x as Record<string,unknown>)[k]===v));
  };
  const q={select(_columns:string,options?:{count?:string}){count=!!options?.count;return q;},eq(k:string,v:unknown){filters[k]=v;return q;},gte(){return q;},order(){return q;},limit(){return q;},
   insert(v:Record<string,unknown>){if(table!=="portfolio_cv_leads"||v.email!==email||v.ruc!==company)throw Error("Non-fixture insert blocked");inserted=v;return q;},
   async maybeSingle(){return {data:rows()[0]??null,error:null};},async single(){return {data:rows()[0]??null,error:null};},
   then(resolve:(v:unknown)=>unknown){return Promise.resolve(resolve({data:rows(),count:count?0:null,error:null}));}};
  return q;
 },
 storage:{from(bucket:string){if(bucket!=="cga-mail-files")throw Error("Unexpected fixture bucket");return {async createSignedUrl(path:string,seconds:number){if(path!==owner+"/"+file||seconds!==30)throw Error("Unexpected fixture storage request");return {data:{signedUrl:"https://example.invalid/synthetic-pdf"},error:null};}}}}
};
export async function qaFetch(url:RequestInfo|URL,_init?:RequestInit){
 if(String(url)==="https://challenges.cloudflare.com/turnstile/v0/siteverify")return Response.json({success:false,"error-codes":["invalid-input-response"]});
 if(String(url)==="https://api.resend.com/emails")throw Error("QA prevents all mail");
 throw Error("QA prevents external fetch");
}
