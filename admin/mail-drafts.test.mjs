import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const fmt="data:text/javascript;base64,"+Buffer.from(await readFile(new URL("./mail-format.js",import.meta.url),"utf8")).toString("base64");
const {outgoingRichV2}=await import(fmt);
const js=(await readFile(new URL("./mail-drafts.js",import.meta.url),"utf8")).replace("./mail-format.js?v=4",fmt);
const {validateDraft,createDraftStore,canReleaseDraftAttempt}=await import("data:text/javascript;base64,"+Buffer.from(js).toString("base64"));
const accounts=["hola@christianarleo.com","correo@christianarleo.com"],id="12345678-1234-4123-8123-123456789abc";
const payload={v:1,sender:accounts[0],to:"",subject:"Borrador",categories:["general","prospectos"],source:outgoingRichV2({v:2,b:[{k:"p",r:[["QA",{m:3}]]}]}),rich:true,signature:"",reply:null,attempt:null};
let actor=id,row=null,writes=0,n=0;
const sb={from(table){assert.equal(table,"portfolio_crm_drafts");let action="read",filter={},value=null;const q={select(){return q},eq(k,v){filter[k]=v;return q},insert(v){action="insert";value=v;return q},update(v){action="update";value=v;return q},delete(){action="delete";return q},async maybeSingle(){const matches=row&&Object.entries(filter).every(([k,v])=>row[k]===v);if(action==="read")return {data:matches?structuredClone(row):null};if(action==="insert"){if(row)return {error:{code:"23505"}};row=structuredClone(value);writes++;return {data:{revision:row.revision}};}if(!matches)return {data:null};if(action==="update"){row={...row,...structuredClone(value)};writes++;return {data:{revision:row.revision}};}const revision=row.revision;row=null;writes++;return {data:{revision}}}};return q}};
const open=()=>createDraftStore({sb,actor:()=>actor,accounts});
async function check(label,fn){await fn();n++;console.log("PASS "+label);}
await check("draft canonical rich source and plain fallback",()=>{assert.deepEqual(validateDraft(payload,accounts),payload);assert.equal(validateDraft({...payload,rich:false,source:"**literal**"},accounts).source,"**literal**");});
await check("draft rejects malformed data and arbitrary markup",()=>{for(const delta of [{sender:"other@example.invalid"},{source:"<img src=x>"},{source:"[CGA-RICH-V2]\n{}"},{reply:"wrong"},{attempt:"wrong"},{rich:false},{subject:"x".repeat(181)},{categories:["general","general"]},{categories:["general","clientes","prospectos","alertas"]}])assert.throws(()=>validateDraft({...payload,...delta},accounts));});
await check("draft save and recovery",async()=>{const a=open();assert.equal(await a.load(),null);await a.save(payload);const b=open();assert.deepEqual(await b.load(),payload);assert.equal(row.user_id,id);});
await check("draft stale update and delete rejected",async()=>{const a=open(),b=open();await a.load();await b.load();await a.save({...payload,subject:"New"});await assert.rejects(b.save({...payload,subject:"Stale"}),/conflicto/);await assert.rejects(b.remove(),/descartar/);assert.equal(row.payload.subject,"New");});
await check("draft unchanged state skips duplicate writes",async()=>{const a=open();const v=await a.load(),before=writes;await a.save(v);assert.equal(writes,before);});
await check("draft session change prevents writes",async()=>{const a=open();await a.load();actor=null;await assert.rejects(a.save(payload),/Sesión/);await assert.rejects(a.remove(),/Sesión/);actor=id;});
await check("draft attempt preserved through recovery",async()=>{const a=open();await a.load();await a.save({...payload,attempt:id});const b=open();assert.equal((await b.load()).attempt,id);await b.remove();assert.equal(row,null);});
await check("draft validates attachment references",()=>{const d={...payload,attachments:[id]};assert.deepEqual(validateDraft(d,accounts),d);assert.throws(()=>validateDraft({...d,attachments:[id,id]},accounts));assert.throws(()=>validateDraft({...d,attachments:["wrong"]},accounts));});
await check("V2 draft preserves To/CC/CCO, legacy cannot drop fields",async()=>{
 const d={...payload,v:2,recipient_fields:{additional_to:"more@example.invalid",cc:"copy@example.invalid",bcc:"hid"}};
 assert.deepEqual(validateDraft(d,accounts),d);
 for(const delta of [{v:1},{recipient_fields:{...d.recipient_fields,extra:"x"}},{recipient_fields:{...d.recipient_fields,cc:[]}}, {recipient_fields:{additional_to:"",cc:"",bcc:""}},{recipient_fields:{...d.recipient_fields,bcc:"a".repeat(2541)}}])assert.throws(()=>validateDraft({...d,...delta},accounts));
 const a=open();await a.load();await a.save(d);const b=open();assert.deepEqual(await b.load(),d);await b.remove();
});
await check("definitive fresh rejection releases, prior ambiguity and conflicts remain locked",()=>{
 for(const status of ["invalid_email","unavailable","uncertain_previous","contact_blocked","recipient_changed","invalid_reply"]){assert.equal(canReleaseDraftAttempt(status,null),true);assert.equal(canReleaseDraftAttempt(status,id),false);}
 for(const status of ["conflict","pending","uncertain","storage_unavailable",undefined]){assert.equal(canReleaseDraftAttempt(status,null),false);assert.equal(canReleaseDraftAttempt(status,id),false);}
 assert.equal(canReleaseDraftAttempt("failed",id),true);
});
console.log(JSON.stringify({passes:n,failures:0,scope:"mock data adapter, no live RLS or DB writes"}));
