import {attachMailFormat} from "/admin/mail-format-ui.js";
import {askSchedule as actualAskSchedule,parseScheduleTime} from "/admin/mail-schedule-ui.js";
import {prepareForwardDraft} from "/admin/mail-forward.mjs";
import {crmSenderChoice,CRM_SENDERS} from "/admin/solicitudes.js";
import {createMailCategoryPicker} from "/admin/mail-category-ui.mjs";
import {createRecipientControls,hasRecipientExtras,recipientConfirmation,mailRecipientCapability} from "/admin/mail-recipients-ui.mjs";
const q=new URLSearchParams(location.search);document.documentElement.dataset.theme=q.get("theme")||"dark";
document.documentElement.style.colorScheme=document.documentElement.dataset.theme;
const el=id=>document.getElementById(id);
let isAdmin=true,currentUser={id:"synthetic-actor"},draftOpening=false,mailboxCategoriesCache=null,draftDirty=false,activeDraftFlush=null;
let mailboxMode="received",mailboxAccount="",mailboxPage=0;
const categories=[{category_id:"general",name:"General"}];
const loadMailCategories=async()=>categories;
const mailLibrary={listAttachments:async()=>[],get:async()=>null,list:async()=>[],listShareable:async()=>[]};
const signatureStore={snapshot:()=>({items:[],defaults:{}})},signatureManager={open:()=>{}};
const notice=()=>{},loadMailbox=async()=>{};
let enabled=true,calls=[],confirmations=[],writes=[],removed=false;
const sb={functions:{invoke:async(name,{body})=>{
 if(body.action==="capabilities")return {data:{status:"ok",multi_recipient:enabled}};
 calls.push({name,body});return {data:{status:body.action==="schedule"?"scheduled":"accepted"}};
}}};
const scheduleCall=async()=>({enabled:true,multi_recipient:enabled});
const askSchedule=async()=>new Date(Date.now()+86400000).toISOString();
window.CGADialog={confirm:async text=>{confirmations.push(text);return true;}};
const legacy={v:1,sender:CRM_SENDERS[0],to:"main@example.invalid",subject:"Propuesta sintética",source:"Contenido sintético sin destinatarios reales.",rich:false,signature:"",reply:null,attempt:null,categories:["general"]};
const fields={additional_to:"other@example.invalid",cc:"copy@example.invalid",bcc:"hidden@example.invalid"};
let saved={...legacy,v:2,recipient_fields:fields};
const createDraftStore=()=>({load:async()=>structuredClone(saved),save:async v=>{writes.push(structuredClone(v));saved=structuredClone(v);},remove:async()=>{removed=true;saved=null;}});
/*__REAL_COMPOSER__*/
const root=el("mailComposerHost"),pause=ms=>new Promise(r=>setTimeout(r,ms)),checks=[];
function check(name,v){if(!v)throw Error(name);checks.push(name)}
async function until(fn){for(let i=0;i<100;i++){if(fn())return;await pause(30);}throw Error("operation timeout");}
const capture=q.get("capture")==="composer";
try{
 await openMailboxComposer(root);await pause(100);
 const form=root.querySelector("form"),field=label=>[...form.querySelectorAll("label")].find(x=>x.textContent===label);
 check("actual composer",Boolean(form));check("CC restored",el(field("CC").htmlFor).value===fields.cc);check("CCO restored",el(field("CCO").htmlFor).value===fields.bcc);
 check("extra To restored",el(field("Más destinatarios (Para)").htmlFor).value===fields.additional_to);
 check("viewport",innerWidth===Number(q.get("width")));check("no horizontal page overflow",document.documentElement.scrollWidth<=innerWidth+1);
 if(!capture){
  form.querySelector('button[type="submit"]').click();
  await until(()=>calls.length===1&&removed);
  check("versioned immediate request",calls[0].body.context==="general_multi_v1"&&calls[0].body.cc[0]===fields.cc&&calls[0].body.bcc[0]===fields.bcc&&calls[0].body.additional_to[0]===fields.additional_to);
  check("confirmation includes all groups",confirmations[0].includes("CCO: "+fields.bcc)&&confirmations[0].includes(fields.additional_to));
  check("draft attempt preserves all fields",writes.some(v=>v.v===2&&v.attempt&&v.recipient_fields.bcc===fields.bcc));
  saved={...legacy,v:2,recipient_fields:fields};removed=false;
  await openMailboxComposer(root);await pause(100);
  root.querySelector(".cgaComposerSchedule").click();
  await until(()=>calls.length===2&&removed);
  check("scheduled payload intact",calls[1].name==="portfolio-crm-scheduled"&&calls[1].body.context==="general_multi_v1"&&calls[1].body.bcc[0]===fields.bcc&&calls[1].body.action==="schedule");
  saved={...legacy,v:2,recipient_fields:fields};enabled=false;removed=false;
  await openMailboxComposer(root);await pause(100);
  const restored=root.querySelector("form");restored.querySelector('button[type="submit"]').click();await pause(150);
  check("disabled backend cannot drop BCC",calls.length===2&&root.textContent.includes("no está habilitado")&&!removed);
  // Real composer receives a forward seed, but must never replace the current draft.
  const prepared=await prepareForwardDraft({message_id:"00000000-0000-4000-8000-000000000001",direction:"inbound",sender:"original@example.invalid",subject:"Original",body:"Literal <img src=x>",created_at:"2026-12-06T10:00:00Z",attachment_count:0},{sender:CRM_SENDERS[0]});
  await openMailboxComposer(root,null,prepared.draft);
  check("forward cannot overwrite open composer",root.querySelector("form")===restored&&saved.recipient_fields.bcc===fields.bcc);
  restored.querySelector(".cgaComposerDiscard").click();await until(()=>!root.querySelector("form"));
  enabled=true;await openMailboxComposer(root,null,prepared.draft);await until(()=>root.querySelector("form"));
  check("forward opens actual composer and saves new draft",saved?.subject==="Fwd: Original"&&saved?.to===""&&saved?.attempt===null&&root.querySelector(".cgaMailVisual")?.textContent.includes("Literal <img src=x>")&&!root.querySelector(".cgaMailVisual img"));
  const pending=actualAskSchedule();const dialog=document.querySelector(".cgaScheduleDialog[open]");
  check("real schedule dialog",Boolean(dialog));const zone=dialog.querySelector('select[aria-label="Zona horaria"]');zone.value="America/Lima";zone.dispatchEvent(new Event("change"));
  [...dialog.querySelectorAll("button")].find(x=>x.textContent==="Mañana, 09:00").click();
  const value=dialog.querySelector('input[type="datetime-local"]').value;check("preset in selected timezone",value.endsWith("T09:00"));
  const expected=parseScheduleTime(value,Date.now(),"America/Lima");[...dialog.querySelectorAll("button")].find(x=>x.textContent==="Confirmar fecha").click();
  check("timezone dialog returns UTC",await pending===expected);
 }
 document.body.dataset.qa="pass";
}catch(e){document.body.dataset.qa="fail";document.body.dataset.error=e.message;}
finally{document.body.dataset.report=JSON.stringify({status:document.body.dataset.qa,error:document.body.dataset.error||null,width:innerWidth,theme:q.get("theme"),checks});}
