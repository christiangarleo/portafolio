import {createMailboxService} from "/admin/mailbox-state.mjs";
import {createMailCategoryPicker} from "/admin/mail-category-ui.mjs";
import {sentText} from "/admin/mail-format.js";
import {prepareForwardDraft} from "/admin/mail-forward.mjs";
import {outboundRecipientText,recipientConfirmation} from "/admin/mail-recipients-ui.mjs";
const theme=new URLSearchParams(location.search).get("theme")||"dark";
document.documentElement.dataset.theme=theme;
document.documentElement.style.colorScheme=theme;
const el=id=>document.getElementById(id);
const CRM_SENDERS=["hola@christianarleo.com","correo@christianarleo.com"];
let isAdmin=true,currentUser={id:"fixture-admin"};
let mailboxMode="received",mailboxAccount="",mailboxPage=0,mailboxGeneration=0,mailboxSearch="",mailboxCategory="",mailboxUnassigned=false,mailboxSelected=new Map(),mailboxCategoriesCache=null;
let mailboxGroupMode=false,mailboxThreadKey=null,mailboxReturnPage=0;
let mailboxPersonalTag="";
let mailboxPreferences=null,mailboxPreferenceEpoch=0,mailboxSettingsGeneration=0;
let mailboxPreferenceRead=null,mailboxPreferenceWrite=null;
let preferenceReadBarrier=null,preferenceWriteBarrier=null;
const fixturePreferences=new Map();
const catalog=["clientes","prospectos","proyectos","preventa","general","proveedores","alianzas","administrativo","personal","publicidad","alertas"].map((id,i)=>({category_id:id,name:id[0].toUpperCase()+id.slice(1),sort_order:i}));
const mk=(n,patch={})=>({message_id:"10000000-0000-4000-8000-"+String(n).padStart(12,"0"),direction:"inbound",sender:"fixture@example.invalid",recipients:[CRM_SENDERS[0]],subject:"Fixture "+n,body:"Contenido sintético <img src=x onerror=alert(1)>",created_at:"2026-12-01T09:00:00Z",category_ids:["general"],category_names:["General"],attachment_count:0,...patch});
const rows=[mk(1,{subject:"Propuesta sintética"}),mk(2,{subject:"Consulta sin clasificar",category_ids:[],category_names:[]}),mk(3,{subject:"Archivado",archived_at:"2026-12-01T00:00:00Z"}),mk(4,{subject:"Papelera reciente",deleted_at:new Date(Date.now()-86400000).toISOString()}),mk(5,{subject:"Papelera vencida",deleted_at:new Date(Date.now()-8*86400000).toISOString()}),mk(6,{direction:"outbound",subject:"Envío incierto",sender:CRM_SENDERS[0],recipient:"fixture@example.invalid",status:"uncertain"}),mk(7,{direction:"outbound",subject:"Envío aceptado",sender:CRM_SENDERS[0],recipient:"fixture@example.invalid",status:"accepted"}),mk(8,{subject:"Contacto "+ "a".repeat(100),sender:"a".repeat(120)+"@example.invalid",attachment_count:1}),...Array.from({length:31},(_,i)=>mk(i+20,{subject:"Paginación "+i,recipients:[CRM_SENDERS[1]],lead_id:"fixture"}))];
const calls=[],notices=[],observations=[],checks=[];
const sb={from:()=>({select(){return this},eq(){return this},order(){return this},limit:async()=>({data:[{file_id:"fixture-file"}]}),then(resolve){resolve({data:catalog})}}),rpc:async(name,args)=>{
 calls.push({name,args});
 if(name==="cga_mailbox_get_preferences"){const actor=currentUser.id,barrier=preferenceReadBarrier;if(barrier)await barrier;return {data:fixturePreferences.get(actor)||{page_size:30,grouped:false,shortcuts_enabled:false}};}
 if(name==="cga_mailbox_save_preferences"){const actor=currentUser.id,barrier=preferenceWriteBarrier,data={page_size:args.p_page_size,grouped:args.p_grouped,shortcuts_enabled:args.p_shortcuts_enabled};if(barrier&&!await barrier)return {error:{message:"fixture rejected write"}};fixturePreferences.set(actor,data);return {data};}
 if(name==="cga_outbound_recipients")return {data:{recipient:"fixture@example.invalid",additional_to:[],cc:["copy@example.invalid"],bcc:["hidden@example.invalid"]}};
 if(name==="cga_mailbox_thread")return {data:{total:1,items:[{message_id:rows[6].message_id,direction:"outbound",created_at:rows[6].created_at,sender:CRM_SENDERS[0],subject:"Respuesta vinculada",preview:"Texto <img src=x onerror=alert(1)>"}]}};
 if(name==="cga_mailbox_personal_tag_catalog")return {data:[...new Set(rows.flatMap(x=>x.personal_tags||[]))]};
 if(name==="cga_mailbox_set_personal_tags"){const row=rows.find(x=>x.message_id===args.p_message_id&&x.direction===args.p_direction);row.personal_tags=args.p_tags;return {data:{tags:args.p_tags}};}
 if(name==="cga_mailbox_list_personal"){
  const r=rows.filter(x=>{
   const v=args.p_view,live=!x.deleted_at,active=live&&!x.archived_at;
   const matches=v==="received"?x.direction==="inbound"&&active:v==="unread"?x.direction==="inbound"&&active&&!x.read_at:v==="starred"?live&&!!x.starred_at:v==="archived"?live&&!!x.archived_at:v==="trash"?!!x.deleted_at:v==="sent"?x.direction==="outbound"&&active:v==="pending"?x.direction==="inbound"&&active&&!x.category_ids.length:false;
   return matches&&(!args.p_account||(x.direction==="inbound"?x.recipients.includes(args.p_account):x.sender===args.p_account))&&(!args.p_category||x.category_ids.includes(args.p_category))&&(!args.p_tag||(x.personal_tags||[]).some(t=>t.toLowerCase()===args.p_tag.toLowerCase()))&&(!args.p_unassigned||x.direction==="inbound"&&!x.lead_id)&&(!args.p_search||[x.subject,x.sender,x.body].join(" ").toLowerCase().includes(args.p_search.toLowerCase()));
  });
  let page=r;if(args.p_grouped){
   const groups=new Map();for(const x of r){const key=x===rows[0]||x===rows[1]?"inbound:"+rows[0].message_id:x.direction+":"+x.message_id;const members=groups.get(key)||[];members.push(x);groups.set(key,members);}
   page=[...groups].flatMap(([key,members])=>(args.p_thread_key===null?members.slice(0,1):args.p_thread_key===key?members:[]).map(x=>({...x,thread_key:key,matching_count:members.length,matching_unread:members.filter(m=>m.direction==="inbound"&&!m.read_at).length})));
  }
  return {data:{items:page.slice(args.p_offset,args.p_offset+args.p_limit),total:page.length}};
 }
 const ids=[...args.p_inbound_ids,...args.p_outbound_ids];
 for(const x of rows.filter(x=>ids.includes(x.message_id))){
  if(name==="cga_mailbox_set_categories"){x.category_ids=args.p_categories;x.category_names=args.p_categories.map(c=>catalog.find(i=>i.category_id===c).name);continue;}
  const stamp=new Date().toISOString();
  switch(args.p_action){case "read":x.read_at=stamp;break;case "unread":x.read_at=null;break;case "star":x.starred_at=stamp;break;case "unstar":x.starred_at=null;break;case "archive":x.archived_at=stamp;break;case "unarchive":x.archived_at=null;break;case "trash":x.deleted_at=stamp;break;case "restore":x.deleted_at=null;break;}
 }return {data:{updated:ids.length}};
}};
const mailboxService=createMailboxService({sb});
const mailLibrary={get:async()=>({name:"fixture.pdf",size:100,scan_status:"pending"})};
const notice=(s)=>notices.push(s);
const createDraftStore=()=>({load:async()=>({subject:"Borrador sintético",to:"fixture@example.invalid",sender:CRM_SENDERS[0]})});
let scheduled={id:"scheduled-fixture",sender:CRM_SENDERS[0],recipient:"fixture@example.invalid",subject:"Envío futuro",scheduled_at:"2027-01-02T15:00:00Z",status:"scheduled",categories:["general"],has_recipient_groups:true};
const scheduleCall=async(_sb,args)=>{calls.push({name:"schedule",args});if(args.action==="capabilities")return {enabled:true,schedule_actions:true};if(args.action==="list")return {items:[scheduled]};if(args.action==="lookup")return {status:"ok",items:[{...scheduled,recipient_groups:{additional_to:[],cc:["scheduled-copy@example.invalid"],bcc:["scheduled-hidden@example.invalid"]}}]};if(args.action==="reschedule"){scheduled.scheduled_at=args.scheduled_at;return {status:"scheduled"}};if(args.action==="cancel"){scheduled.status="cancelled";return {status:"cancelled"}};if(args.action==="send_now")return {status:"queued_now"};if(args.action==="recover_draft"){scheduled.status="cancelled";return {status:"recovered"}};throw Error("unexpected schedule call")};
const askSchedule=async()=>"2027-01-03T15:00:00Z";
window.CGADialog={confirm:async()=>true};
let draftOpening=false;const openMailboxComposer=async(_root,m,seed)=>calls.push({name:"compose",message:m||null,seed:seed||null});
/*__REAL_NODE_AND_MAILBOX__*/
const root=el("crmMailbox");
const pause=()=>new Promise(r=>setTimeout(r,60));
const click=async(e)=>{if(!e)throw Error("missing control");e.click();await pause()};
const btn=(label,host=root)=>[...host.querySelectorAll("button")].find(b=>b.textContent===label);
const card=title=>[...root.querySelectorAll(".cgaMailboxMessage")].find(x=>x.querySelector("strong")?.textContent===title);
const actionFor=async(title,label)=>{await click(card(title).querySelector(".cgaMailboxOpen"));const action=btn(label,root.querySelector(".cgaMailboxReader"));if(!action)throw Error("reader action missing "+label);return action;};
const input=label=>root.querySelector('[aria-label="'+label+'"]');
const select=async(label,value)=>{const e=input(label);e.value=value;e.dispatchEvent(new Event("change"));await pause()};
const search=async(value)=>{input("Buscar en Comunicaciones").value=value;await click(btn("Buscar"))};
const view=async(label)=>click(btn(label,root.querySelector("nav")));
function check(name,condition){if(!condition)throw Error(name);checks.push(name)}
function observe(name,condition){observations.push({name,met:!!condition})}
try{
 let resolveRead;preferenceReadBarrier=new Promise(r=>resolveRead=r);const initial=loadMailbox(),other=ensureMailboxPreferences();
 check("parallel preferences read uses one request",calls.filter(x=>x.name==="cga_mailbox_get_preferences").length===1);
 resolveRead();await Promise.all([initial,other]);preferenceReadBarrier=null;
 check("nine views",root.querySelectorAll("nav button").length===9);
 check("initial 30 rows",root.querySelectorAll(".cgaMailboxMessage").length===30);
 const settingsHost=el("mailGeneralSettings");
 const fireKey=(target,key,extra={})=>{target.focus();const e=new KeyboardEvent("keydown",{key,bubbles:true,cancelable:true,...extra});target.dispatchEvent(e);return e.defaultPrevented;};
 check("shortcuts initially off",!fireKey(btn("Actualizar"),"/"));
 await renderMailGeneralSettings();const size=settingsHost.querySelector("select"),prefsChecks=settingsHost.querySelectorAll('input[type="checkbox"]');size.value="20";prefsChecks[0].checked=true;prefsChecks[1].checked=true;
 let resolveWrite;preferenceWriteBarrier=new Promise(r=>resolveWrite=r);const originalForm=settingsHost.querySelector("form"),originalSave=btn("Guardar preferencias",settingsHost),writesBefore=calls.filter(x=>x.name==="cga_mailbox_save_preferences").length;
 originalSave.click();await renderMailGeneralSettings();await renderMailGeneralSettings();originalForm.dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}));
 check("reopen during write preserves locked form and single request",settingsHost.querySelector("form")===originalForm&&originalSave.disabled&&calls.filter(x=>x.name==="cga_mailbox_save_preferences").length===writesBefore+1);
 resolveWrite(true);preferenceWriteBarrier=null;await pause();
 check("saved preferences change page size and grouped default",mailboxPreferences.page_size===20&&mailboxGroupMode&&root.querySelectorAll(".cgaMailboxMessage").length===20&&calls.at(-1).args.p_limit===20);
 await click(btn("Siguiente"));check("configured server offset",calls.at(-1).args.p_offset===20);
 check("search shortcut focused",fireKey(btn("Actualizar"),"/")&&document.activeElement===input("Buscar en Comunicaciones"));
 check("typing not intercepted",!fireKey(input("Buscar en Comunicaciones"),"c"));
 check("modifier not intercepted",!fireKey(btn("Actualizar"),"c",{ctrlKey:true}));
 check("compose shortcut routes only to draft",fireKey(btn("Actualizar"),"c")&&calls.at(-1).name==="compose");
 check("refresh shortcut",fireKey(btn("Actualizar"),"r"));await pause();
 await renderMailGeneralSettings();await click(btn("Restablecer valores",settingsHost));check("reset not yet persisted",mailboxPreferences.page_size===20);
 await click(btn("Guardar preferencias",settingsHost));check("restore default configuration",mailboxPreferences.page_size===30&&!mailboxGroupMode&&!mailboxPreferences.shortcuts_enabled&&root.querySelectorAll(".cgaMailboxMessage").length===30);
 // A failed write leaves the last committed preferences intact and unlocks the same form.
 await renderMailGeneralSettings();let rejectWrite;preferenceWriteBarrier=new Promise(r=>rejectWrite=r);settingsHost.querySelector("select").value="50";btn("Guardar preferencias",settingsHost).click();rejectWrite(false);preferenceWriteBarrier=null;await pause();
 check("failed preference write preserves cache and unlocks",mailboxPreferences.page_size===30&&!btn("Guardar preferencias",settingsHost).disabled&&settingsHost.textContent.includes("No se pudieron guardar"));
 settingsHost.hidden=true;
 await click(btn("Siguiente"));check("pagination server offset",calls.filter(x=>x.name==="cga_mailbox_list_personal").at(-1).args.p_offset===30);
 await click(btn("Anterior"));
 await click(input("Agrupar conversaciones"));check("grouped server RPC",calls.at(-1).name==="cga_mailbox_list_personal"&&calls.at(-1).args.p_grouped===true&&calls.at(-1).args.p_thread_key===null);
 const groupedCard=card("Propuesta sintética");check("group summary counts without implicit selection",groupedCard.textContent.includes("2 mensajes coincidentes")&&!groupedCard.querySelector('input[type=checkbox]'));
 await click(groupedCard.querySelector(".cgaMailboxOpen"));check("group drilldown individual rows",root.querySelectorAll(".cgaMailboxMessage").length===2&&!!card("Consulta sin clasificar")&&!!card("Propuesta sintética").querySelector('input[type=checkbox]')&&calls.at(-1).args.p_thread_key==="inbound:"+rows[0].message_id);
 await click(card("Propuesta sintética").querySelector('input[type=checkbox]'));check("group drilldown selection",mailboxSelected.size===1);
 await click(btn("Volver a conversaciones"));check("group back clears selection",mailboxSelected.size===0&&mailboxThreadKey===null);
 await click(input("Agrupar conversaciones"));check("ungrouped RPC restored",calls.at(-1).name==="cga_mailbox_list_personal"&&calls.at(-1).args.p_grouped===false);
 await click(await actionFor("Propuesta sintética","Etiquetas"));let tagDialog=document.querySelector(".cgaMailboxPersonalTagDialog[open]");tagDialog.querySelector("input").value="Seguimiento, Prioridad";await click(btn("Guardar etiquetas",tagDialog));
 check("personal tags saved separate from category",rows[0].personal_tags.join(",")==="Seguimiento,Prioridad"&&rows[0].category_ids.join(",")==="general"&&card("Propuesta sintética").textContent.includes("Seguimiento"));
 await select("Filtrar por etiqueta personal","Seguimiento");check("personal tag server filter",root.querySelectorAll(".cgaMailboxMessage").length===1&&calls.at(-1).args.p_tag==="Seguimiento");
 await click(input("Agrupar conversaciones"));check("tag filter combines with grouping",calls.at(-1).args.p_tag==="Seguimiento"&&calls.at(-1).args.p_grouped&&root.querySelectorAll(".cgaMailboxMessage").length===1);
 await click(input("Agrupar conversaciones"));await click(await actionFor("Propuesta sintética","Etiquetas"));tagDialog=document.querySelector(".cgaMailboxPersonalTagDialog[open]");tagDialog.querySelector("input").value="";await click(btn("Guardar etiquetas",tagDialog));check("last personal tag removed resets filter",rows[0].personal_tags.length===0&&mailboxPersonalTag==="");
 await select("Filtrar por cuenta corporativa",CRM_SENDERS[0]);
 await select("Filtrar por categoría","general");
 await search("Propuesta");
 check("combined search",root.querySelectorAll(".cgaMailboxMessage").length===1&&!!card("Propuesta sintética"));
 const args=calls.filter(x=>x.name==="cga_mailbox_list_personal").at(-1).args;
 check("server filters",args.p_account===CRM_SENDERS[0]&&args.p_category==="general"&&args.p_search==="Propuesta");
 await search("");await select("Filtrar por categoría","");
 const c=card("Propuesta sintética");await click(c.querySelector(".cgaMailboxOpen"));const reader=root.querySelector(".cgaMailboxReader"),column=root.querySelector(".cgaMailboxColumn");
 check("safe message text",reader.querySelector(".crmMailBody").textContent.includes("<img")&&!reader.querySelector(".crmMailBody img"));
 check("reader focus",document.activeElement===reader.querySelector("h3"));
 await click(btn("Ver conversación",reader));const threadPanel=reader.querySelector('[aria-label="Mensajes relacionados"]');
 check("explicit thread reader safe text",threadPanel.textContent.includes("Respuesta vinculada")&&threadPanel.textContent.includes("<img")&&!threadPanel.querySelector("img")&&calls.some(x=>x.name==="cga_mailbox_thread"&&x.args.p_message_id===rows[0].message_id));
 await click(btn("Ver conversación",reader));check("thread reader collapse",threadPanel.hidden);
 await click(btn("Reenviar",reader));check("forward routes new draft without copied recipients",calls.some(x=>x.name==="compose"&&x.seed?.to===""&&x.seed?.subject==="Fwd: Propuesta sintética"&&x.seed?.attempt===null));check("reader outside list",!column.contains(reader)&&reader.querySelector("h3").textContent==="Propuesta sintética");
 const desktop=root.clientWidth>=840;check("responsive detail layout",getComputedStyle(reader).display!=="none"&&(getComputedStyle(column).display!=="none")===desktop);await click(btn("Volver a mensajes",reader));check("return focus",document.activeElement===c.querySelector(".cgaMailboxOpen")&&getComputedStyle(column).display!=="none");
 observe("independent desktop reader / mobile detail",true);
 observe("explicit star accessible name",!![...c.querySelectorAll("button")].find(b=>/destac/i.test(b.getAttribute("aria-label")||"")));
 const quietStar=c.querySelector(".cgaMailboxStar");
 check("mailbox uses one canonical star icon",quietStar?.querySelectorAll(":scope > svg.cgaIcon").length===1&&quietStar.querySelector("use").getAttribute("href")==="/theme/icons.svg?v=20261208-i00#star"&&quietStar.querySelector("svg").getAttribute("aria-hidden")==="true"&&quietStar.querySelector("svg").getAttribute("focusable")==="false");
 const box=c.querySelector('input[type=checkbox]');await click(box);
 check("bulk selection",root.querySelector(".cgaMailboxBulk").textContent.includes("1 seleccionados"));
 await click(btn("Destacar",root.querySelector(".cgaMailboxBulk")));await view("Destacados");
 check("star view",!!card("Propuesta sintética"));const starred=card("Propuesta sintética").querySelector(".cgaMailboxStar");check("star state controls fill",starred?.getAttribute("aria-pressed")==="true"&&getComputedStyle(starred.querySelector("svg")).fill===getComputedStyle(starred.querySelector("svg")).color);await click(await actionFor("Propuesta sintética","Archivar"));await view("Archivados");
 check("archive view",!!card("Propuesta sintética"));await click(await actionFor("Propuesta sintética","Desarchivar"));await view("Recibidos");
 await click(await actionFor("Propuesta sintética","Leído"));await view("No leídos");check("read state",!card("Propuesta sintética"));
 await view("Recibidos");await click(await actionFor("Propuesta sintética","No leído"));await view("No leídos");check("unread state",!!card("Propuesta sintética"));
 await view("Pendientes");check("unclassified view",!!card("Consulta sin clasificar")&&!card("Propuesta sintética"));
 await click(await actionFor("Consulta sin clasificar","Clasificar"));const dialog=document.querySelector("dialog[open]");
 check("classification dialog",!!dialog);await click(btn("Clientes",dialog));await click(btn("Guardar clasificación",dialog));
 check("classification leaves pending",!card("Consulta sin clasificar"));
 await view("Recibidos");await click(await actionFor("Propuesta sintética","Papelera"));await view("Papelera");
 check("trash view",!!card("Propuesta sintética"));check("expired restore blocked",(await actionFor("Papelera vencida","Expirado")).disabled);
 await click(await actionFor("Propuesta sintética","Restaurar"));check("restore removes trash",!card("Propuesta sintética"));
 await view("Enviados");check("uncertain protected",(await actionFor("Envío incierto","Papelera")).disabled);check("sender-only recipient detail",root.querySelector(".cgaMailboxReader").textContent.includes("CCO: hidden@example.invalid")&&!root.querySelector(".cgaMailboxColumn").textContent.includes("hidden@example.invalid"));
 await view("Programados");check("scheduled view",root.textContent.includes("Envío futuro"));check("scheduled list hides CCO",!root.textContent.includes("scheduled-hidden@example.invalid"));
 await click(btn("Ver destinatarios"));check("explicit owner detail",root.textContent.includes("scheduled-hidden@example.invalid")&&calls.some(x=>x.name==="schedule"&&x.args.action==="lookup"));await click(btn("Ocultar destinatarios"));check("scheduled detail cleared",!root.textContent.includes("scheduled-hidden@example.invalid"));
 await click(btn("Cambiar fecha"));check("reschedule routed",calls.some(x=>x.name==="schedule"&&x.args.action==="reschedule"&&typeof x.args.expected_at==="string"));
 await click(btn("Enviar ahora"));check("send now routed with expected timestamp",calls.some(x=>x.name==="schedule"&&x.args.action==="send_now"&&x.args.expected_at===scheduled.scheduled_at));await click(btn("Recuperar como borrador"));check("recover routed to drafts",calls.some(x=>x.name==="schedule"&&x.args.action==="recover_draft")&&mailboxMode==="drafts");scheduled.status="scheduled";await view("Programados");await click(btn("Cancelar envío"));check("cancel routed",scheduled.status==="cancelled"&&!btn("Cancelar envío")&&calls.some(x=>x.name==="schedule"&&x.args.action==="cancel"&&typeof x.args.expected_at==="string"));
 await view("Borradores");check("draft view",root.textContent.includes("Borrador sintético"));
 await search("no-match");observe("draft search respected",!root.textContent.includes("Borrador sintético"));
 await search("");await select("Filtrar por cuenta corporativa",CRM_SENDERS[1]);check("draft account filter",!root.textContent.includes("Borrador sintético"));await select("Filtrar por cuenta corporativa",CRM_SENDERS[0]);await select("Filtrar por categoría","clientes");check("draft category filter",!root.textContent.includes("Borrador sintético"));await select("Filtrar por categoría","general");check("draft category match",root.textContent.includes("Borrador sintético"));await select("Filtrar por categoría","");await click(btn("Abrir borrador"));check("draft opens composer",calls.at(-1).name==="compose");
 await view("Recibidos");await click(await actionFor("Contacto "+"a".repeat(100),"Ver adjuntos (1)"));
 check("quarantine",root.textContent.includes("En cuarentena")&&!btn("Descargar"));
 const long=[...root.querySelectorAll(".cgaMailboxMessage")].find(x=>x.textContent.includes("Contacto "));
 await click(btn("Volver a mensajes",root.querySelector(".cgaMailboxReader")));const action=long.querySelector(".cgaMailboxAction"),cs=getComputedStyle(action);
 observe("quiet action borders",parseFloat(cs.borderTopWidth)===0&&cs.boxShadow==="none");
 const toolbar=root.querySelector(".cgaMailboxFilters"),selects=[...toolbar.querySelectorAll(":scope > select")],toolbarRect=toolbar.getBoundingClientRect();
 observe("all mailbox filters remain labeled and in bounds",selects.length===3&&selects.every(s=>s.getAttribute("aria-label")&&s.getBoundingClientRect().left>=toolbarRect.left-1&&s.getBoundingClientRect().right<=toolbarRect.right+1));
 if(innerWidth>=1000)observe("desktop filters share a row",selects.every(s=>Math.abs(s.getBoundingClientRect().top-selects[0].getBoundingClientRect().top)<=2));
 else observe("small-screen filters have touch size",selects.every(s=>s.getBoundingClientRect().height>=(innerWidth<=640?44:40)));

 observe("viewport overflow absent",document.documentElement.scrollWidth<=innerWidth+1);
 observe("message row fits container",long.scrollWidth<=long.clientWidth+1);
 observe("actual requested viewport",innerWidth===Number(new URLSearchParams(location.search).get("width")));
 // Verify cap across actual page changes (not a fabricated Map).
 rows.push(...Array.from({length:105},(_,i)=>mk(100+i,{subject:"Selección "+i})));
 await search("Selección");for(let page=0;page<4;page++){for(const checkbox of root.querySelectorAll(".cgaMailboxMessage input[type=checkbox]"))checkbox.click();if(page<3)await click(btn("Siguiente"));}
 check("selection cap",mailboxSelected.size===100&&notices.includes("Máximo 100 mensajes por operación."));
 await click(btn("Limpiar selección"));check("clear selection",mailboxSelected.size===0);
 await search("");await click(await actionFor("Propuesta sintética","Clasificar"));const oldDialog=document.querySelector("dialog[open]"),oldSave=btn("Guardar clasificación",oldDialog);
 check("category layout",getComputedStyle(oldDialog.querySelector(".cgaMailCategoryPicker")).display==="flex");
 // Start a save under the original actor, then switch session before its response.
 settingsHost.hidden=false;await renderMailGeneralSettings();settingsHost.querySelector("select").value="50";let finishOld;preferenceWriteBarrier=new Promise(r=>finishOld=r);btn("Guardar preferencias",settingsHost).click();
 const originalActor=currentUser.id,oldCalls=calls.length;isAdmin=false;resetMailboxSession();oldSave.click();await pause();
 check("logout clears state",!root.childNodes.length&&!document.querySelector(".cgaMailboxCategoryDialog")&&mailboxSelected.size===0&&mailboxCategoriesCache===null&&mailboxMode==="received"&&mailboxAccount===""&&mailboxSearch===""&&mailboxCategory===""&&mailboxPage===0&&!mailboxGroupMode&&mailboxThreadKey===null&&mailboxPersonalTag===""&&mailboxPreferences===null&&calls.length===oldCalls);
 isAdmin=true;currentUser={id:"fixture-admin-next"};await loadMailbox();finishOld(true);preferenceWriteBarrier=null;await pause();check("stale preference write cannot alter new actor",fixturePreferences.get(originalActor)?.page_size===50&&!fixturePreferences.has(currentUser.id)&&mailboxPreferences.page_size===30&&mailboxPreferenceWrite===null&&!settingsHost.childNodes.length);
 check("new actor clean view",root.querySelector("nav button[aria-pressed=true]").textContent==="Recibidos"&&input("Buscar en Comunicaciones").value===""&&mailboxPreferences.page_size===30&&!mailboxPreferences.shortcuts_enabled);
 check("all observations satisfied",observations.every(x=>x.met));
 const capture=new URLSearchParams(location.search).get("capture");
 if(capture==="settings"){
  await view("Recibidos");await search("");const settings=el("mailSettingsPanel");settings.hidden=false;settingsHost.hidden=false;await renderMailGeneralSettings();
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const bounds=settings.getBoundingClientRect(),labels=[...settingsHost.querySelectorAll("label")],viewport={width:document.documentElement.clientWidth,height:document.documentElement.clientHeight};
  check("settings capture form mounted",Boolean(settingsHost.querySelector("form")));
  check("settings fixture UTF-8 heading",document.characterSet==="UTF-8"&&settings.querySelector(".cgaComposerHeader strong").textContent==="Configuración rápida"&&settings.querySelector("#mailSettingsClose").getAttribute("aria-label")==="Cerrar configuración"&&settings.querySelector("#mailSettingsClose svg.cgaIcon use")?.getAttribute("href")?.endsWith("#close"));
  const geometry={left:bounds.left,right:bounds.right,top:bounds.top,bottom:bounds.bottom,width:bounds.width,height:bounds.height,viewport,display:getComputedStyle(settings).display,position:getComputedStyle(settings).position};
  if(!(bounds.width>0&&bounds.height>0&&bounds.right<=viewport.width+1&&bounds.left>=0&&bounds.top>=0&&bounds.bottom<=viewport.height+1))throw Error("settings capture bounds: "+JSON.stringify(geometry));
  check("settings capture visible",true);
  check("settings controls labeled",labels.length===3&&labels.every(l=>l.querySelector("input,select")&&l.textContent.trim()));
  check("settings fits without horizontal overflow",settings.scrollWidth<=settings.clientWidth+1);
 }
 if(capture==="list"||capture==="reader"){
  await view("Recibidos");await search("");
  if(capture==="reader"){const target=card("Propuesta sintética");check("capture fixture exists",Boolean(target));await click(target.querySelector(".cgaMailboxOpen"));check("capture reader visible",root.querySelector(".cgaMailboxReader").textContent.includes("Propuesta sintética"));}
  else check("capture list visible",root.querySelectorAll(".cgaMailboxMessage").length>0);
 }
 document.body.dataset.qa="pass";
}catch(e){document.body.dataset.qa="fail";document.body.dataset.error=e.message;}
finally{
 const report={status:document.body.dataset.qa,error:document.body.dataset.error||null,theme,width:innerWidth,checks,observations};
 parent.document.body.dataset.report=JSON.stringify(report);
 parent.document.body.dataset.qa=report.status;
}
