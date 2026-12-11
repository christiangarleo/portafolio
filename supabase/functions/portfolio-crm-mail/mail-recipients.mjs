// CGM-20: additive, bounded recipient contract. Old clients cannot silently send
// a truncated multi-recipient intent: new external contexts are versioned;
// scheduled payloads retain the old context but use an invalid legacy recipient.
export const MAX_RECIPIENTS=10;
const addressPattern=/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/u;
export function normalizeAddress(value){
 if(typeof value!=="string")throw Error("invalid_recipients");
 const v=value.trim().toLowerCase();
 if(!v||v.length>254||/[\x00-\x1f\x7f]/u.test(v)||!addressPattern.test(v))throw Error("invalid_recipients");
 return v;
}
const keys=["additional_to","cc","bcc"];
export function normalizeExtraRecipients(input,primary=null){
 const seen=new Set(primary===null?[]:[normalizeAddress(primary)]),out={};
 for(const key of keys){
  const list=input?.[key]===undefined?[]:input[key];
  if(!Array.isArray(list)||list.length>=MAX_RECIPIENTS)throw Error("invalid_recipients");
  out[key]=list.map(value=>{const addr=normalizeAddress(value);if(seen.has(addr))throw Error("invalid_recipients");seen.add(addr);return addr;}).sort();
 }
 if(out.additional_to.length+out.cc.length+out.bcc.length>=MAX_RECIPIENTS)throw Error("invalid_recipients");
 return out;
}
export function hasExtraRecipients(r){return keys.some(k=>r[k].length>0)}
export function decodeRecipientIntent(input){
 const queued=input?.recipient_contract==="multi-v1";
 const external=typeof input?.context==="string"&&input.context.endsWith("_multi_v1");
 if(input?.recipient_contract!==undefined&&!queued)throw Error("invalid_recipients");
 if(queued&&(external||input.context!=="general"||input.recipient!==""))throw Error("invalid_recipients");
 const context=external?input.context.slice(0,-9):input?.context;
 if(!["general","rejection","followup"].includes(context))throw Error("invalid");
 const primary=context==="general"?normalizeAddress(queued?input.primary_recipient:input.recipient):external?normalizeAddress(input.expected_recipient):null;
 if(input?.expected_recipient!==undefined&&(!external||context==="general"))throw Error("invalid_recipients");
 if(!queued&&input?.primary_recipient!==undefined)throw Error("invalid_recipients");
 const extra=normalizeExtraRecipients(input,primary);
 const multi=queued||external;
 if(multi!==hasExtraRecipients(extra))throw Error("invalid_recipients");
 return {context,primary,extra,multi};
}
export function makeQueuedRecipientPayload(intent){
 return intent.multi?{recipient:"",recipient_contract:"multi-v1",primary_recipient:intent.primary,...intent.extra}:{recipient:intent.primary};
}
export function providerRecipients(reservation,intent){
 const primary=normalizeAddress(reservation?.recipient);
 if(intent.primary!==null&&primary!==intent.primary)throw Error("reservation_mismatch");
 if(!intent.multi){if(hasExtraRecipients(normalizeExtraRecipients(reservation,primary)))throw Error("reservation_mismatch");return {to:[primary]};}
 const stored=normalizeExtraRecipients(reservation,primary);
 if(!keys.every(k=>Array.isArray(reservation[k])&&JSON.stringify(stored[k])===JSON.stringify(intent.extra[k])))throw Error("reservation_mismatch");
 return {to:[primary,...stored.additional_to],...(stored.cc.length?{cc:stored.cc}:{}),...(stored.bcc.length?{bcc:stored.bcc}:{})};
}
