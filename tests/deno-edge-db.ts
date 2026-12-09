// Test-only client. No network, secrets, real identities or provider access.
export const fixture={actor:"00000000-0000-4000-8000-000000000001",queries:[] as any[]};
const row={id:"a1000000-0000-4000-8000-000000000001",actor_id:fixture.actor,status:"scheduled",scheduled_at:"2027-01-01T00:00:00Z",detail:null,payload:{recipient_contract:"multi-v1",primary_recipient:"primary@example.invalid",additional_to:[],cc:[],bcc:["hidden@example.invalid"],subject:"Synthetic",sender:"hola@christianarleo.com"}};
export function createClient(url:string,key:string){
 if(url!=="http://fixture.invalid"||key!=="fixture-only")throw Error("unexpected client configuration");
 return {auth:{getUser:async(token:string)=>token==="fixture-admin"?{data:{user:{id:fixture.actor,email:"admin@example.invalid"}}}:token==="fixture-other"?{data:{user:{id:"00000000-0000-4000-8000-000000000002",email:"other@example.invalid"}}}:{data:{user:null},error:{message:"denied"}}},from(table:string){
  const filters:Record<string,unknown>={}; const q={select(){return q},eq(k:string,v:unknown){filters[k]=v;return q},order(){return q},limit(){fixture.queries.push({table,filters:{...filters}});if(table!=="portfolio_crm_scheduled_mail")throw Error("unexpected query");return Promise.resolve({data:filters.actor_id===fixture.actor&&(!filters.id||filters.id===row.id)?[row]:[]})},async maybeSingle(){fixture.queries.push({table,filters:{...filters}});if(table==="portfolio_cv_admins")return {data:filters.user_id===fixture.actor?{approved_email:"admin@example.invalid"}:null};if(table==="portfolio_crm_schedule_control")return {data:{enabled:false}};throw Error("unexpected query "+table)}};
  return q;
 },async rpc(){throw Error("unexpected RPC")}};
}
