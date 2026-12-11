export function isRetiredInboundError(error){return error?.code==="P0001"&&error?.message==="cga_retired_inbound_id";}
export async function retiredInbound(db,emailId){const r=await db.rpc("cga_is_retired_inbound",{p_provider_id:emailId});if(r.error||typeof r.data!=="boolean")throw Error("retirement_lookup_unavailable");return r.data;}
