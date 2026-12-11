import {parseRichV2,PREFIX_V2,FILES_PREFIX,FILE_UUID,FILE_COUNT} from "./mail-format.js?v=4";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validId=v=>v===null||typeof v==="string"&&uuid.test(v);
const CATEGORY_IDS=new Set(["clientes","prospectos","proyectos","preventa","general","proveedores","alianzas","administrativo","personal","publicidad","alertas"]);
export function validateDraft(value,accounts){
 if(!value||typeof value!=="object"||![1,2].includes(value.v)||(!accounts.includes(value.sender)&&value.sender!=="")||typeof value.to!=="string"||value.to.length>254||typeof value.subject!=="string"||value.subject.length>180||typeof value.source!=="string"||value.source.length>5000||typeof value.rich!=="boolean"||typeof value.signature!=="string"||value.signature.length>64||!validId(value.reply)||!validId(value.attempt))throw Error("Borrador inválido.");
 const raw=value.recipient_fields;
 if(value.v===1&&raw!==undefined)throw Error("Borrador de destinatarios inválido.");
 let recipientFields;
 if(value.v===2){
  if(!raw||typeof raw!=="object"||Array.isArray(raw)||Object.keys(raw).sort().join(",")!=="additional_to,bcc,cc"||Object.values(raw).some(x=>typeof x!=="string")||Object.values(raw).join("").length>2540||!Object.values(raw).join("").trim())throw Error("Borrador de destinatarios inválido.");
  recipientFields={additional_to:raw.additional_to,cc:raw.cc,bcc:raw.bcc};
 }
 const categories=value.categories===undefined?["general"]:value.categories;
 if(!Array.isArray(categories)||categories.length<1||categories.length>3||categories.some(x=>typeof x!=="string"||!CATEGORY_IDS.has(x))||new Set(categories).size!==categories.length)throw Error("Categorías de borrador inválidas.");
 if(value.rich&&value.source){if(!value.source.startsWith(PREFIX_V2))throw Error("Formato de borrador inválido.");parseRichV2(value.source);}
 if(value.source.startsWith(FILES_PREFIX)||!value.rich&&value.source.startsWith(PREFIX_V2))throw Error("Formato de borrador inválido.");
 const attachments=value.attachments;if(attachments!==undefined&&(!Array.isArray(attachments)||attachments.length>FILE_COUNT||attachments.some(id=>typeof id!=="string"||!FILE_UUID.test(id))||new Set(attachments).size!==attachments.length))throw Error("Adjuntos de borrador inválidos.");
 return {v:value.v,sender:value.sender,to:value.to,...(recipientFields?{recipient_fields:recipientFields}:{}),subject:value.subject,categories:[...categories],source:value.source,rich:value.rich,signature:value.signature,reply:value.reply,attempt:value.attempt,...(attachments!==undefined?{attachments:[...attachments]}:{})};
}
// One active draft per authorized user. All writes use CAS; no local storage.
export function createDraftStore({sb,actor,accounts}){
 const table="portfolio_crm_drafts",owner=actor();
 if(!owner)throw Error("Sesión no autorizada.");
 let revision=null,loaded=false,baseline="",busy=false;
 function guard(){if(actor()!==owner)throw Error("Sesión modificada.");}
 async function load(){guard();const r=await sb.from(table).select("revision,payload").eq("user_id",owner).maybeSingle();guard();if(r.error)throw Error("No se pudo consultar el borrador.");const data=r.data;if(data&&!uuid.test(data.revision))throw Error("Revisión inválida.");const value=data?validateDraft(data.payload,accounts):null;revision=data?.revision||null;baseline=value?JSON.stringify(value):"";loaded=true;return value;}
 async function save(value){guard();if(!loaded||busy)throw Error("Guardado no disponible.");const payload=validateDraft(value,accounts),serialized=JSON.stringify(payload);if(serialized===baseline)return;busy=true;try{
  const next=crypto.randomUUID(),row={revision:next,payload,updated_at:new Date().toISOString()};
  const q=revision?sb.from(table).update(row).eq("user_id",owner).eq("revision",revision):sb.from(table).insert({user_id:owner,...row});
  const r=await q.select("revision").maybeSingle();guard();if(r.error||r.data?.revision!==next)throw Error("No se guardó: posible conflicto con otra pestaña. No cierres este borrador.");revision=next;baseline=serialized;
 }finally{busy=false;}}
 async function remove(){guard();if(!loaded||busy)throw Error("Guardado no disponible.");if(!revision)return;busy=true;try{const r=await sb.from(table).delete().eq("user_id",owner).eq("revision",revision).select("revision").maybeSingle();guard();if(r.error||r.data?.revision!==revision)throw Error("No se pudo descartar el borrador guardado.");revision=null;baseline="";}finally{busy=false;}}
 return {load,save,remove};
}

// Definitive rejection of a fresh request can release its draft. Never discard
// a previous ambiguous attempt solely on a later validation/conflict result.
const preReservationRejections=new Set(["invalid_recipients","multi_recipient_disabled","schedule_disabled","invalid_date","invalid","invalid_category","files_not_configured","invalid_files","contact_blocked","decision_changed","limit","duplicate","failed","invalid_reply","sender_not_configured","invalid_sender","sender_mismatch","invalid_email","unavailable","uncertain_previous","recipient_changed"]);
export function canReleaseDraftAttempt(status,previousAttempt){
 return status==="failed"||(!previousAttempt&&preReservationRejections.has(status));
}
