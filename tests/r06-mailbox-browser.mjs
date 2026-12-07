import {createMailboxService} from "/admin/mailbox-state.mjs";
import {createMailCategoryPicker} from "/admin/mail-category-ui.mjs";
import {sentText} from "/admin/mail-format.js";
const theme=new URLSearchParams(location.search).get("theme")||"dark";
document.documentElement.dataset.theme=theme;
document.documentElement.style.colorScheme=theme;
const el=id=>document.getElementById(id);
const CRM_SENDERS=["hola@christianarleo.com","correo@christianarleo.com"];
let isAdmin=true,currentUser={id:"fixture-admin"};
let mailboxMode="received",mailboxAccount="",mailboxPage=0,mailboxGeneration=0,mailboxSearch="",mailboxCategory="",mailboxUnassigned=false,mailboxSelected=new Map(),mailboxCategoriesCache=null;
const catalog=["clientes","prospectos","proyectos","preventa","general","proveedores","alianzas","administrativo","personal","publicidad","alertas"].map((id,i)=>({category_id:id,name:id[0].toUpperCase()+id.slice(1),sort_order:i}));
const mk=(n,patch={})=>({message_id:"10000000-0000-4000-8000-"+String(n).padStart(12,"0"),direction:"inbound",sender:"fixture@example.invalid",recipients:[CRM_SENDERS[0]],subject:"Fixture "+n,body:"Contenido sintético <img src=x onerror=alert(1)>",created_at:"2026-12-01T09:00:00Z",category_ids:["general"],category_names:["General"],attachment_count:0,...patch});
const rows=[mk(1,{subject:"Propuesta sintética"}),mk(2,{subject:"Consulta sin clasificar",category_ids:[],category_names:[]}),mk(3,{subject:"Archivado",archived_at:"2026-12-01T00:00:00Z"}),mk(4,{subject:"Papelera reciente",deleted_at:new Date(Date.now()-86400000).toISOString()}),mk(5,{subject:"Papelera vencida",deleted_at:new Date(Date.now()-8*86400000).toISOString()}),mk(6,{direction:"outbound",subject:"Envío incierto",sender:CRM_SENDERS[0],recipient:"fixture@example.invalid",status:"uncertain"}),mk(7,{direction:"outbound",subject:"Envío aceptado",sender:CRM_SENDERS[0],recipient:"fixture@example.invalid",status:"accepted"}),mk(8,{subject:"Contacto "+ "a".repeat(100),sender:"a".repeat(120)+"@example.invalid",attachment_count:1}),...Array.from({length:31},(_,i)=>mk(i+20,{subject:"Paginación "+i,recipients:[CRM_SENDERS[1]],lead_id:"fixture"}))];
const calls=[],notices=[],observations=[],checks=[];
const sb={from:()=>({select(){return this},eq(){return this},order(){return this},limit:async()=>({data:[{file_id:"fixture-file"}]}),then(resolve){resolve({data:catalog})}}),rpc:async(name,args)=>{
 calls.push({name,args});
 if(name==="cga_mailbox_list"){
  const r=rows.filter(x=>{
   const v=args.p_view,live=!x.deleted_at,active=live&&!x.archived_at;
   const matches=v==="received"?x.direction==="inbound"&&active:v==="unread"?x.direction==="inbound"&&active&&!x.read_at:v==="starred"?live&&!!x.starred_at:v==="archived"?live&&!!x.archived_at:v==="trash"?!!x.deleted_at:v==="sent"?x.direction==="outbound"&&active:v==="pending"?x.direction==="inbound"&&active&&!x.category_ids.length:false;
   return matches&&(!args.p_account||(x.direction==="inbound"?x.recipients.includes(args.p_account):x.sender===args.p_account))&&(!args.p_category||x.category_ids.includes(args.p_category))&&(!args.p_unassigned||x.direction==="inbound"&&!x.lead_id)&&(!args.p_search||[x.subject,x.sender,x.body].join(" ").toLowerCase().includes(args.p_search.toLowerCase()));
  });return {data:{items:r.slice(args.p_offset,args.p_offset+args.p_limit),total:r.length}};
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
let scheduled={id:"scheduled-fixture",sender:CRM_SENDERS[0],recipient:"fixture@example.invalid",subject:"Envío futuro",scheduled_at:"2027-01-02T15:00:00Z",status:"scheduled",categories:["general"]};
const scheduleCall=async(_sb,args)=>{calls.push({name:"schedule",args});if(args.action==="capabilities")return {enabled:true};if(args.action==="list")return {items:[scheduled]};if(args.action==="reschedule"){scheduled.scheduled_at=args.scheduled_at;return {status:"scheduled"}};if(args.action==="cancel"){scheduled.status="cancelled";return {status:"cancelled"}};throw Error("unexpected schedule call")};
const askSchedule=async()=>"2027-01-03T15:00:00Z";
window.CGADialog={confirm:async()=>true};
const openMailboxComposer=async(_root,m)=>calls.push({name:"compose",message:m||null});
/*__REAL_NODE_AND_MAILBOX__*/
const root=el("crmMailbox");
const pause=()=>new Promise(r=>setTimeout(r,60));
const click=async(e)=>{if(!e)throw Error("missing control");e.click();await pause()};
const btn=(label,host=root)=>[...host.querySelectorAll("button")].find(b=>b.textContent===label);
const card=title=>[...root.querySelectorAll(".cgaMailboxMessage")].find(x=>x.querySelector("strong")?.textContent===title);
const input=label=>root.querySelector('[aria-label="'+label+'"]');
const select=async(label,value)=>{const e=input(label);e.value=value;e.dispatchEvent(new Event("change"));await pause()};
const search=async(value)=>{input("Buscar en Comunicaciones").value=value;await click(btn("Buscar"))};
const view=async(label)=>click(btn(label,root.querySelector("nav")));
function check(name,condition){if(!condition)throw Error(name);checks.push(name)}
function observe(name,condition){observations.push({name,met:!!condition})}
try{
 await loadMailbox();
 check("nine views",root.querySelectorAll("nav button").length===9);
 check("initial 30 rows",root.querySelectorAll(".cgaMailboxMessage").length===30);
 await click(btn("Siguiente"));check("pagination server offset",calls.filter(x=>x.name==="cga_mailbox_list").at(-1).args.p_offset===30);
 await click(btn("Anterior"));
 await select("Filtrar por cuenta corporativa",CRM_SENDERS[0]);
 await select("Filtrar por categoría","general");
 await search("Propuesta");
 check("combined search",root.querySelectorAll(".cgaMailboxMessage").length===1&&!!card("Propuesta sintética"));
 const args=calls.filter(x=>x.name==="cga_mailbox_list").at(-1).args;
 check("server filters",args.p_account===CRM_SENDERS[0]&&args.p_category==="general"&&args.p_search==="Propuesta");
 await search("");await select("Filtrar por categoría","");
 const c=card("Propuesta sintética");await click(c.querySelector("summary"));
 check("safe message text",c.querySelector("details").open&&c.querySelector(".crmMailBody").textContent.includes("<img")&&!c.querySelector(".crmMailBody img"));
 observe("independent desktop reader / mobile detail",!!root.querySelector("[data-mail-reader],.cgaMailboxReader"));
 observe("explicit star accessible name",!![...c.querySelectorAll("button")].find(b=>/destac/i.test(b.getAttribute("aria-label")||"")));
 const box=c.querySelector('input[type=checkbox]');await click(box);
 check("bulk selection",root.querySelector(".cgaMailboxBulk").textContent.includes("1 seleccionados"));
 await click(btn("Destacar",root.querySelector(".cgaMailboxBulk")));await view("Destacados");
 check("star view",!!card("Propuesta sintética"));await click(btn("Archivar",card("Propuesta sintética")));await view("Archivados");
 check("archive view",!!card("Propuesta sintética"));await click(btn("Desarchivar",card("Propuesta sintética")));await view("Recibidos");
 await click(btn("Leído",card("Propuesta sintética")));await view("No leídos");check("read state",!card("Propuesta sintética"));
 await view("Recibidos");await click(btn("No leído",card("Propuesta sintética")));await view("No leídos");check("unread state",!!card("Propuesta sintética"));
 await view("Pendientes");check("unclassified view",!!card("Consulta sin clasificar")&&!card("Propuesta sintética"));
 await click(btn("Clasificar",card("Consulta sin clasificar")));const dialog=document.querySelector("dialog[open]");
 check("classification dialog",!!dialog);await click(btn("Clientes",dialog));await click(btn("Guardar clasificación",dialog));
 check("classification leaves pending",!card("Consulta sin clasificar"));
 await view("Recibidos");await click(btn("Papelera",card("Propuesta sintética")));await view("Papelera");
 check("trash view",!!card("Propuesta sintética"));check("expired restore blocked",btn("Expirado",card("Papelera vencida")).disabled);
 await click(btn("Restaurar",card("Propuesta sintética")));check("restore removes trash",!card("Propuesta sintética"));
 await view("Enviados");check("uncertain protected",btn("Papelera",card("Envío incierto")).disabled);
 await view("Programados");check("scheduled view",root.textContent.includes("Envío futuro"));
 await click(btn("Cambiar fecha"));check("reschedule routed",calls.some(x=>x.name==="schedule"&&x.args.action==="reschedule"));
 await click(btn("Cancelar envío"));check("cancel routed",scheduled.status==="cancelled"&&!btn("Cancelar envío"));
 await view("Borradores");check("draft view",root.textContent.includes("Borrador sintético"));
 await search("no-match");observe("draft search respected",!root.textContent.includes("Borrador sintético"));
 await search("");await click(btn("Abrir borrador"));check("draft opens composer",calls.at(-1).name==="compose");
 await view("Recibidos");await click(btn("Ver adjuntos (1)",rows.length&&[...root.querySelectorAll(".cgaMailboxMessage")].find(x=>x.textContent.includes("Contacto "))));
 check("quarantine",root.textContent.includes("En cuarentena")&&!btn("Descargar"));
 const long=[...root.querySelectorAll(".cgaMailboxMessage")].find(x=>x.textContent.includes("Contacto "));
 const action=long.querySelector(".cgaMailboxAction"),cs=getComputedStyle(action);
 observe("quiet action borders",parseFloat(cs.borderTopWidth)===0&&cs.boxShadow==="none");
 observe("viewport overflow absent",document.documentElement.scrollWidth<=innerWidth+1);
 observe("message row fits container",long.scrollWidth<=long.clientWidth+1);
 observe("actual requested viewport",innerWidth===Number(new URLSearchParams(location.search).get("width")));
 document.body.dataset.qa="pass";
}catch(e){document.body.dataset.qa="fail";document.body.dataset.error=e.message;}
finally{
 const report={status:document.body.dataset.qa,error:document.body.dataset.error||null,theme,width:innerWidth,checks,observations};
 parent.document.body.dataset.report=JSON.stringify(report);
 parent.document.body.dataset.qa=report.status;
}
