// Pure projection after the handler has scoped the query to the approved owner.
export function scheduledMailView(row,detail=false){
 const p=row.payload||{},multi=p.recipient_contract==="multi-v1";
 return {id:row.id,status:row.status,scheduled_at:row.scheduled_at,detail:row.detail,subject:p.subject,sender:p.sender,
  recipient:multi?p.primary_recipient:p.recipient,
  ...(multi?{has_recipient_groups:true}:{}),
  ...(multi&&detail?{recipient_groups:{additional_to:p.additional_to,cc:p.cc,bcc:p.bcc}}:{}),
  categories:Array.isArray(p.categories)?p.categories:["general"]};
}
