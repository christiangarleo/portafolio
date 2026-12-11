import {parseFiles,parseRichV2,decodeOutgoing} from "../portfolio-crm-mail/mail-format.js";
import {decodeRecipientIntent} from "../portfolio-crm-mail/mail-recipients.mjs";
import {normalizeMailCategories} from "../portfolio-crm-mail/mail-categories.mjs";
export function recoverScheduledDraft(payload){
 const intent=decodeRecipientIntent(payload);
 if(intent.context!=="general")throw Error("unsupported_draft");
 if(!["hola@christianarleo.com","correo@christianarleo.com"].includes(payload.sender)||typeof payload.subject!=="string"||!payload.subject.trim()||payload.subject.length>180)throw Error("unsupported_draft");
 let source=payload.body,format=payload.format??null,manifest=[];
 decodeOutgoing(source,format??undefined);
 if(format==="cga-files-v1"){const envelope=parseFiles(source);source=envelope.b;format=envelope.f;manifest=envelope.a;}
 if(format!==null&&format!=="cga-rich-v2")throw Error("unsupported_draft");
 if(format==="cga-rich-v2")parseRichV2(source);
 const recipient_fields=Object.fromEntries(Object.entries(intent.extra).map(([k,v])=>[k,v.join(", ")]));
 return {draft:{v:intent.multi?2:1,sender:payload.sender,to:intent.primary,...(intent.multi?{recipient_fields}:{}),subject:payload.subject,source,rich:format==="cga-rich-v2",signature:"",reply:payload.in_reply_to??null,attempt:null,categories:normalizeMailCategories(payload.categories??["general"]),attachments:manifest.filter(x=>x.d==="a").map(x=>x.id)},manifest};
}
