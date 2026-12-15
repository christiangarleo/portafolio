import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.57.0/+esm";
import { attachMailFormat } from "./mail-format-ui.js?v=31-integral";
import {createProfileStore} from "./mail-profile.mjs?v=1";
import {mountMailProfile} from "./mail-profile-ui.mjs?v=1";
import { createSignatureStore } from "./mail-signatures.js?v=3";
import { createSignatureManager } from "./mail-signatures-ui.js?v=17-svg";
import { createDocumentService } from "./document-service.js?v=13-integral";
import { mountCVLibrary } from "./cv-library-ui.js?v=14-integral";
import { createDraftStore,canReleaseDraftAttempt } from "./mail-drafts.js?v=5-r08";
import {createRecipientControls,hasRecipientExtras,recipientConfirmation,mailRecipientCapability,outboundRecipientText} from "./mail-recipients-ui.mjs?v=2";
import {scheduleCall,askSchedule} from "./mail-schedule-ui.js?v=2";
import {prepareForwardDraft} from "./mail-forward.mjs?v=1";
import { sentText } from "./mail-format.js?v=4";
import {createMailboxService} from "./mailbox-state.mjs?v=5-preferences";
import {loadMailCategories,createMailCategoryPicker} from "./mail-category-ui.mjs?v=1";
import { createLeadCRM, CRM_SENDERS, crmSenderChoice } from "./solicitudes.js?v=31-integral";
const sb = createClient("https://gprhevdotoykofrxbufv.supabase.co", "sb_publishable_vTBBhrnC-kevNf9AJeZiyw_zGG4AB_I", { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
const mailboxService=createMailboxService({sb});
const el=id=>document.getElementById(id);
const status=el("status");
let noticeTimer;
function notice(msg,error=false,options={}){
  clearTimeout(noticeTimer);
  status.replaceChildren();
  const success=options.success===true&&!error;
  status.dataset.success=String(success);
  if(success){
    const check=document.createElementNS("http://www.w3.org/2000/svg","svg");
    check.setAttribute("viewBox","0 0 36 36");check.setAttribute("aria-hidden","true");check.classList.add("crmToastCheck");
    const ring=document.createElementNS(check.namespaceURI,"circle");ring.setAttribute("cx","18");ring.setAttribute("cy","18");ring.setAttribute("r","15");
    const mark=document.createElementNS(check.namespaceURI,"path");mark.setAttribute("d","M10 18 l5 5 l11 -11");check.append(ring,mark);
    const copy=document.createElement("div");copy.className="crmToastCopy";
    const title=document.createElement("strong");title.textContent=msg;copy.append(title);
    if(options.detail){const detail=document.createElement("small");detail.textContent=options.detail;copy.append(detail);}
    status.append(check,copy);
  }else status.append(document.createTextNode(msg));
  const close=document.createElement("button");
  close.type="button";close.textContent="×";close.setAttribute("aria-label","Cerrar mensaje");close.dataset.cgaIconOnly="close";
  close.style.cssText="float:right;margin:-6px -7px -6px 10px;padding:3px 8px;font-size:21px;background:transparent;border:0;color:inherit;cursor:pointer;";
  close.addEventListener("click",()=>{clearTimeout(noticeTimer);status.hidden=true;});
  status.append(close);status.dataset.error=String(error);status.hidden=false;
  if(success)noticeTimer=setTimeout(()=>{status.hidden=true;},4000);
}
const publicPortfolioBucket="portafolio";
const publicPortfolioFiles={
  en:"Christian_Arleo_Portfolio_EN.pdf",
  es:"Christian_Arleo_Portafolio.pdf",
  es_a3:"Christian_Arleo_Portafolio_ES_A3.pdf",
  en_a3:"Christian_Arleo_Portfolio_EN_A3.pdf"
};
const portfolioSuffix={es:"Es",en:"En",es_a3:"EsA3",en_a3:"EnA3"};
let publishedPortfolios=new Set();

const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
if (hashParams.get("error_code")) {
  const code=hashParams.get("error_code");
  notice(code === "otp_expired"
    ? "El enlace de confirmación venció o ya fue utilizado. Si tu cuenta ya está confirmada, ingresá con tu correo y contraseña; si no, solicitá un correo nuevo."
    : "No se completó la confirmación. Intentá ingresar o reenviar el correo.", true);
  window.history.replaceState({}, "", window.location.pathname + window.location.search);
}
let currentUser=null, isAdmin=false, documents=[];let draftOpening=false,activeDraftFlush=null,draftDirty=false;
window.addEventListener("beforeunload",e=>{if(draftDirty){e.preventDefault();e.returnValue="";}});
const documentService=createDocumentService({sb,actor:()=>isAdmin?currentUser?.id:null});
const mailLibrary=documentService;
const cvLibrary={list:documentService.listCV,upload:documentService.uploadCV,edit:documentService.editCV,download:id=>documentService.download(id,{cvOnly:true}),sharePDF:documentService.sharePDF,listFilePreferences:documentService.listFilePreferences,setFavorite:documentService.setFavorite,setTags:documentService.setTags,markRecent:documentService.markRecent,previewPDF:documentService.previewPDF,clear:documentService.clear};
const documentLibrary={...cvLibrary,list:documentService.listDocuments,upload:documentService.uploadDocument,download:id=>documentService.download(id),listShares:documentService.listShares,rotateShare:documentService.rotateShare,revokeShare:documentService.revokeShare};
let cvLibraryCount=null;
const libraryUI=mountCVLibrary({library:documentLibrary,el,notice,refreshUses:loadDocuments,getUses:id=>documentsLoaded?documents.filter(x=>x.library_file_id===id):null,onCount:value=>{cvLibraryCount=value;el("statCV").textContent=value===null?"—":String(value);}});
const signatureStore=createSignatureStore({richVersion:2,auth:sb.auth,actor:()=>isAdmin?currentUser?.id:null,accounts:CRM_SENDERS});
const signatureManager=createSignatureManager({richVersion:2,assetLibrary:mailLibrary,root:el("mailSignatureSettings"),store:signatureStore,accounts:CRM_SENDERS,confirm:message=>window.CGADialog.confirm(message,{danger:true})});
const profileStore=createProfileStore({sb,actor:()=>isAdmin?currentUser?.id:null});
const profileManager=mountMailProfile({root:el("mailProfileSettings"),store:profileStore,actor:()=>isAdmin?currentUser?.id:null,confirm:message=>window.CGADialog.confirm(message,{danger:true})});
const settingsToggle=el("mailSettingsToggle"),settingsPanel=el("mailSettingsPanel");function closeMailSettings(){settingsPanel.hidden=true;settingsToggle.setAttribute("aria-expanded","false");}settingsToggle.onclick=()=>{if(!isAdmin)return;settingsPanel.hidden=!settingsPanel.hidden;settingsToggle.setAttribute("aria-expanded",String(!settingsPanel.hidden));if(!settingsPanel.hidden)void renderMailGeneralSettings();};el("mailSettingsClose").onclick=()=>{closeMailSettings();settingsToggle.focus();};document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!settingsPanel.hidden&&!document.querySelector("dialog[open]")){closeMailSettings();settingsToggle.focus();}});
function show(screen){
  el("mailSettingsToggle").hidden=screen!=="app";
  if(screen!=="app"){activeDraftFlush=null;draftDirty=false;el("mailSettingsPanel").hidden=true;el("mailSettingsToggle").setAttribute("aria-expanded","false");el("mailComposerHost").replaceChildren();}
  el("loginPanel").hidden=screen!=="login";
  el("pendingPanel").hidden=screen!=="pending";
  el("app").hidden=screen!=="app";
  el("adminLogoutHeader").hidden=screen!=="app";
  if(screen!=="app"){libraryUI.clear();documents=[];documentsLoaded=false;++assignmentGeneration;signatureStore.reset();signatureManager.reset();profileStore.reset();profileManager.reset();resetMailboxSession();}
}
async function verifyAdmin(){
  const {data:{user},error}=await sb.auth.getUser();
  if(error||!user){ currentUser=null;isAdmin=false;show("login");return; }
  if(currentUser?.id!==user.id){isAdmin=false;profileStore.reset();profileManager.reset();resetMailboxSession();}
  currentUser=user;
  const found=await sb.from("portfolio_cv_admins").select("user_id").eq("user_id",user.id).maybeSingle();
  if (found.error) {
    isAdmin=false;
    show("pending");
    const dataApiDown=found.error.code==="PGRST002" || found.status===503 || found.error.code==="3F000";
    el("pendingTitle").textContent=dataApiDown?"Servicio de datos no disponible":"No se pudo comprobar tu permiso";
    el("pendingMessage").textContent=dataApiDown
      ? "Tu cuenta está autenticada, pero Supabase no puede consultar la base de datos. Esto no significa que tu usuario carezca de autorización."
      : "Supabase devolvió un error al consultar los permisos. Podés reintentar o revisar el servicio.";
    el("serviceHint").hidden=!dataApiDown;
    notice("Error de consulta: "+(found.error.message||found.error.code||"desconocido"),true);
    return;
  }
  isAdmin=Boolean(found.data);
  if(!isAdmin){
    // A Supabase Auth session is NOT enough. Revoke this browser session
    // immediately unless the approved owner membership is visible by RLS.
    await sb.auth.signOut();
    currentUser=null;
    show("login");
    notice("Acceso exclusivo de la cuenta autorizada.",true);
    return;
  }
  el("serviceHint").hidden=true;
  try{signatureStore.init(user);}catch{notice("No se pudieron cargar las firmas. Revisá Administrar firmas.",true);}
  show("app");
  navigateAdmin(readAdminView());
  await loadPublicPortfolios();
  await loadLeads();
  refreshOverview();
}
el("authForm").addEventListener("submit",async e=>{
  e.preventDefault();const btn=e.target.querySelector("button[type=submit]");btn.disabled=true;
  const email=el("email").value.trim(),password=el("password").value;
  const {error}=await sb.auth.signInWithPassword({email,password});
  el("password").value="";
  if(error)notice("No se pudo iniciar sesión. Revisá los datos o el estado de la cuenta.",true);
  else await verifyAdmin();
  btn.disabled=false;
});
el("recheck").addEventListener("click",verifyAdmin);
document.querySelectorAll(".logout").forEach(x=>x.addEventListener("click",async()=>{
  if(signatureManager.isBusy()||profileManager.isBusy()){notice("Esperá a que termine el guardado de preferencias.",true);return;}
  if(activeDraftFlush&&!await activeDraftFlush()){if(!await window.CGADialog.confirm("El borrador no se guardó. ¿Cerrar sesión igualmente?",{danger:true}))return;}
  await sb.auth.signOut();
  currentUser=null;isAdmin=false;
  try{sessionStorage.removeItem("cga-admin-view")}catch{}
  show("login");
  notice("Sesión cerrada correctamente.");
}));

el("maintenanceLocal").onclick=async()=>{
 if(!isAdmin||signatureManager.isBusy()||profileManager.isBusy()||draftOpening)return;
 if(!await window.CGADialog.confirm("¿Cerrar esta sesión y limpiar las preferencias y cachés locales de CGA? Los borradores guardados, archivos y solicitudes del servidor se conservan."))return;
 const b=el("maintenanceLocal");b.disabled=true;
 try{
  if(activeDraftFlush&&!await activeDraftFlush())throw Error("No se pudo guardar el borrador. No se hizo la limpieza.");
  const {error}=await sb.auth.signOut({scope:"local"});if(error)throw Error("No se pudo cerrar la sesión local.");
  currentUser=null;isAdmin=false;show("login");
  let incomplete=false;
  try{sessionStorage.removeItem("cga-admin-view");localStorage.removeItem("cga-appearance");}catch{incomplete=true;}
  try{if("caches" in window)for(const key of await caches.keys())if(/^cga[-_:]/i.test(key))await caches.delete(key);}catch{incomplete=true;}
  notice(incomplete?"Sesión cerrada. Parte de la limpieza local está bloqueada por el navegador.":"Sesión y preferencias locales de CGA limpiadas. El caché HTTP y las cookies protegidas se gestionan en el navegador.");
 }catch(e){notice(e.message,true);}finally{b.disabled=false;}
};
el("maintenanceExpired").onclick=async()=>{
 if(!isAdmin)return;const b=el("maintenanceExpired"),out=el("maintenanceStatus");b.disabled=true;out.textContent="Comprobando vencimientos…";
 try{const {data,error}=await sb.rpc("cga_request_expired_cleanup");if(error)throw Error("No se pudo solicitar la limpieza.");
 const labels={no_expired:"No hay archivos vencidos para eliminar.",in_progress:"La limpieza ya está en curso o esperando su próximo intento.",queued:"Limpieza solicitada. Solo se eliminarán archivos ya vencidos."};
 if(!labels[data])throw Error("Respuesta de mantenimiento no válida.");out.textContent=labels[data];await libraryUI.refresh();
 }catch(e){out.textContent=e.message;}finally{b.disabled=false;}
};

let mailboxMode="received",mailboxAccount="",mailboxPage=0,mailboxGeneration=0,mailboxSearch="",mailboxCategory="",mailboxUnassigned=false,mailboxSelected=new Map(),mailboxCategoriesCache=null;
let mailboxGroupMode=false,mailboxThreadKey=null,mailboxReturnPage=0;
let mailboxPersonalTag="";
let mailboxPreferences=null,mailboxPreferenceEpoch=0,mailboxSettingsGeneration=0;
let mailboxPreferenceRead=null,mailboxPreferenceWrite=null;
const adminViews=["overview","leads","mail","cv","portfolio"];
function readAdminView(){
  // An explicit CRM return opens the overview, not the last used module.
  const url=new URL(window.location.href);
  if(url.searchParams.get("view")==="overview"){
    url.searchParams.delete("view");
    try{window.history.replaceState(window.history.state,"",url.pathname+url.search+url.hash)}catch{}
    return "overview";
  }
  try{const v=sessionStorage.getItem("cga-admin-view");return adminViews.includes(v)?v:"overview"}
  catch{return "overview"}
}
function navigateAdmin(view){
  if(!adminViews.includes(view))view="overview";
  for(const name of adminViews){
    const selected=name===view;
    const pane=el({overview:"adminPaneOverview",leads:"adminPaneLeads",mail:"adminPaneMail",cv:"adminPaneCV",portfolio:"adminPanePortfolio"}[name]);
    const tab=document.querySelector('button[data-admin-view="'+name+'"]');
    pane.hidden=!selected;
    tab.setAttribute("aria-selected",String(selected));
    tab.tabIndex=selected?0:-1;
  }
  try{sessionStorage.setItem("cga-admin-view",view)}catch{}
  if(view==="mail")void loadMailbox();
}
el("app").addEventListener("click",event=>{
  const button=event.target.closest("button[data-admin-view],button[data-go-view]");
  if(!button)return;
  if(button.dataset.adminView)navigateAdmin(button.dataset.adminView);
  if(button.dataset.goView){
    navigateAdmin(button.dataset.goView);
    if(button.id==="quickUploadCV"||button.dataset.goUpload==="true")libraryUI.open(true);
    else document.querySelector('button[data-admin-view="'+button.dataset.goView+'"]')?.focus();
  }
});
el("app").querySelector(".adminNavigation").addEventListener("keydown",event=>{
  if(!["ArrowLeft","ArrowRight","Home","End"].includes(event.key))return;
  const current=adminViews.indexOf(event.target.dataset.adminView);
  if(current<0)return;
  event.preventDefault();
  const next=event.key==="Home"?0:event.key==="End"?adminViews.length-1:
    (current+(event.key==="ArrowRight"?1:-1)+adminViews.length)%adminViews.length;
  navigateAdmin(adminViews[next]);
  document.querySelector('button[data-admin-view="'+adminViews[next]+'"]').focus();
});
let documentsLoaded=false,portfoliosLoaded=false;
function refreshOverview(){
  const totals=leadCRM.getSummary();
  el("statPending").textContent=totals.loaded?String(totals.pending):"—";
  el("statActive").textContent=totals.loaded?String(totals.active):"—";
  el("statCV").textContent=cvLibraryCount===null?"—":String(cvLibraryCount);
  el("statPortfolios").textContent=portfoliosLoaded?String(Object.values(publicPortfolioFiles).filter(name=>publishedPortfolios.has(name)).length):"—";
  const target=el("adminPriorities");
  target.replaceChildren();
  function suggestion(message,label,view){
    const item=node("div",undefined,"adminPriorityItem");
    const text=node("p",message);
    const button=node("button",label);
    button.type="button";button.dataset.goView=view;button.dataset.cgaIcon="arrow";
    if(label==="Nuevo CV")button.dataset.goUpload="true";
    item.append(text,button);target.append(item);
  }
  if(totals.loaded&&totals.pending>0)suggestion(
    (totals.pending===1?"1 solicitud por decidir.":totals.pending+" solicitudes por decidir."),
    "Revisar","leads"
  );
  if(totals.loaded&&totals.active>0)suggestion(
    (totals.active===1?"1 solicitud en seguimiento.":totals.active+" solicitudes en seguimiento."),
    "Ver","leads"
  );
  if(cvLibraryCount===0)suggestion(
    "No hay CV en tu biblioteca.",
    "Nuevo CV","cv"
  );
  if(portfoliosLoaded&&!publishedPortfolios.has("Christian_Arleo_Portfolio_EN.pdf"))suggestion(
    "Falta el PDF en inglés.",
    "Publicar","portfolio"
  );
  if(!target.children.length){
    const p=node("p",totals.loaded?"No hay tareas urgentes pendientes en el panel.":"Consultando datos del CRM…");
    target.append(p);
  }
}
function togglePortfolioForm(lang,open){
  const form=el("publicPortfolioForm"+portfolioSuffix[lang]);
  const toggle=el("editPublicPortfolio"+portfolioSuffix[lang]);
  form.hidden=!open;
  toggle.setAttribute("aria-expanded",String(open));
  if(open){
    el("publicPortfolioFile"+portfolioSuffix[lang]).focus();
  }else{
    form.reset();
    toggle.focus();
  }
}
for(const lang of Object.keys(portfolioSuffix)){
  el("editPublicPortfolio"+portfolioSuffix[lang])
    .addEventListener("click",()=>{
      const form=el("publicPortfolioForm"+portfolioSuffix[lang]);
      togglePortfolioForm(lang,form.hidden);
    });
}
el("publicPortfolios").addEventListener("click",event=>{
  const cancel=event.target.closest("button[data-cancel-portfolio]");
  if(cancel)togglePortfolioForm(cancel.dataset.cancelPortfolio,false);
});

const publicPortfolioDisplay={
  es:{label:"español · A4 web",state:"publicPortfolioStateEs",link:"publicPortfolioLinkEs",button:"publicPortfolioButtonEs",file:"publicPortfolioFileEs"},
  en:{label:"inglés · A4 web",state:"publicPortfolioStateEn",link:"publicPortfolioLinkEn",button:"publicPortfolioButtonEn",file:"publicPortfolioFileEn"},
  es_a3:{label:"español · A3 descarga",state:"publicPortfolioStateEsA3",link:"publicPortfolioLinkEsA3",button:"publicPortfolioButtonEsA3",file:"publicPortfolioFileEsA3"},
  en_a3:{label:"inglés · A3 descarga",state:"publicPortfolioStateEnA3",link:"publicPortfolioLinkEnA3",button:"publicPortfolioButtonEnA3",file:"publicPortfolioFileEnA3"}
};
function setPublicPortfolioState(lang,exists){
  const display=publicPortfolioDisplay[lang];
  if(!display)return;
  const badge=el(display.state);
  badge.textContent=exists?"PDF publicado":"Pendiente de publicar";
  const link=el(display.link);
  link.hidden=!exists;
  if(exists){
    const url=sb.storage.from(publicPortfolioBucket).getPublicUrl(publicPortfolioFiles[lang]).data.publicUrl;
    link.href=url+"?v="+Date.now();
  }else{
    link.removeAttribute("href");
  }
  const toggle=el("editPublicPortfolio"+portfolioSuffix[lang]);
  const text=exists?"Reemplazar PDF":"Publicar PDF";
  toggle.replaceChildren(document.createTextNode(text));
  window.CGAIcons?.decorate(toggle);
}
async function loadPublicPortfolios(){
  if(!isAdmin)return;
  const message=el("publicPortfolioStatus");
  message.textContent="Consultando archivos publicados…";
  const {data,error}=await sb.storage.from(publicPortfolioBucket).list("",{limit:100});
  if(error){
    message.textContent="No se pudo comprobar qué archivos hay publicados: "+error.message;
    for(const lang of Object.keys(publicPortfolioDisplay))el(publicPortfolioDisplay[lang].state).textContent="Estado no disponible";
    return;
  }
  publishedPortfolios=new Set((data||[]).map(x=>x.name));
  portfoliosLoaded=true;
  refreshOverview();
  for(const [lang,filename] of Object.entries(publicPortfolioFiles)){
    setPublicPortfolioState(lang,publishedPortfolios.has(filename));
  }
  message.textContent="";
}
el("refreshPublicPortfolios").addEventListener("click",loadPublicPortfolios);
for(const lang of Object.keys(publicPortfolioDisplay)){
  const display=publicPortfolioDisplay[lang];
  const form=el("publicPortfolioForm"+portfolioSuffix[lang]);
  form.addEventListener("submit",async event=>{
    event.preventDefault();
    if(!isAdmin){notice("No autorizado.",true);return;}
    const file=el(display.file).files[0];
    const path=publicPortfolioFiles[lang];
    if(!file||!path||file.size>45*1024*1024||file.size<1024||!file.name.toLowerCase().endsWith(".pdf")){
      notice("Elegí un PDF válido de hasta 45 MB para el portafolio en "+display.label+".",true);return;
    }
    const header=new TextDecoder("latin1").decode(await file.slice(0,8).arrayBuffer());
    if(!header.startsWith("%PDF-")){notice("El archivo seleccionado no es un PDF válido.",true);return;}
    const exists=publishedPortfolios.has(path);
    if(exists&&!await window.CGADialog.confirm("¿Reemplazar el PDF en "+display.label+"? Solo cambiará esta edición. Guardá una copia del anterior.")){
      return;
    }
    const button=el(display.button);
    button.disabled=true;
    const previousText=button.textContent;
    button.textContent="Subiendo PDF…";
    notice((exists?"Reemplazando":"Publicando")+" únicamente el PDF en "+display.label+"…");
    try{
      const {error}=await sb.storage.from(publicPortfolioBucket).upload(path,file,{
        upsert:true,contentType:"application/pdf",cacheControl:"0"
      });
      if(error)throw error;
      publishedPortfolios.add(path);
      setPublicPortfolioState(lang,true);
      togglePortfolioForm(lang,false);
      notice("PDF en "+display.label+" actualizado. Las demás ediciones no cambiaron.");
      await loadPublicPortfolios();
    }catch(error){
      notice("No se pudo actualizar el PDF en "+display.label+": "+(error.message||"Error desconocido"),true);
    }finally{
      button.disabled=false;
      button.textContent=previousText;
      window.CGAIcons?.decorate(button);
      if(publishedPortfolios.has(path))setPublicPortfolioState(lang,true);
    }
  });
}
function node(tag,text,className){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(className)n.className=className;return n;}
let assignmentGeneration=0;
async function loadDocuments(){
 const actor=currentUser?.id,g=++assignmentGeneration;
 if(!isAdmin||!actor){documents=[];documentsLoaded=false;return;}
 const result=[];
 try{
  for(let from=0;;from+=200){
   const {data,error}=await sb.from("portfolio_cv_documents")
    .select("id,lead_id,library_file_id,original_filename,company_name,role_name,retired_at,portal_expires_at")
    .is("retired_at",null).order("id",{ascending:true}).range(from,from+199);
   if(g!==assignmentGeneration||currentUser?.id!==actor||!isAdmin)return;
   if(error)throw Error(error.message||"No se pudieron consultar las asignaciones.");
   result.push(...(data||[]));if(!data||data.length<200)break;
  }
  documents=result;documentsLoaded=true;
 }catch(e){if(g===assignmentGeneration&&currentUser?.id===actor){documents=[];documentsLoaded=false;notice(e.message,true);}}
 if(g===assignmentGeneration&&currentUser?.id===actor&&isAdmin)await libraryUI.refresh();
}
const leadCRM=createLeadCRM({sb,el,node,notice,getDocuments:()=>documents,loadDocuments,cvLibrary,onDeleted:refreshOverview});
async function loadLeads(){await loadDocuments();await leadCRM.load();refreshOverview();}
el("reloadLeads").addEventListener("click",loadLeads);
verifyAdmin().catch(e=>notice(e.message,true));
// Private general mailbox. No raw HTML rendering and no external resources.
function resetMailboxSession(){
 ++mailboxGeneration;++mailboxPreferenceEpoch;++mailboxSettingsGeneration;mailboxPreferences=null;mailboxPreferenceRead=null;mailboxPreferenceWrite=null;el("mailGeneralSettings")?.replaceChildren();el("crmMailbox").onkeydown=null;mailboxPersonalTag="";mailboxGroupMode=false;mailboxThreadKey=null;mailboxReturnPage=0;mailboxMode="received";mailboxAccount="";mailboxPage=0;mailboxSearch="";mailboxCategory="";mailboxUnassigned=false;mailboxSelected.clear();mailboxCategoriesCache=null;
 for(const dialog of document.querySelectorAll(".cgaMailboxCategoryDialog,.cgaMailboxPersonalTagDialog")){if(dialog.open)dialog.close();dialog.remove();}
 el("crmMailbox").replaceChildren();
}
async function ensureMailboxPreferences(){
 if(!isAdmin)return false;
 if(mailboxPreferences)return true;
 const owner=currentUser?.id,epoch=mailboxPreferenceEpoch;
 // Share the same in-flight read for this session, never adopt a result from an old owner.
 const current=()=>isAdmin&&currentUser?.id===owner&&epoch===mailboxPreferenceEpoch;
 let request=mailboxPreferenceRead;
 if(!request){request={owner,epoch,promise:mailboxService.getPreferences()};mailboxPreferenceRead=request;}
 try{
  const saved=await request.promise;if(!current()||request.owner!==owner||request.epoch!==epoch)return false;
  if(!mailboxPreferences){mailboxPreferences=saved;mailboxGroupMode=saved.grouped;}
  return true;
 }finally{if(mailboxPreferenceRead===request)mailboxPreferenceRead=null;}
}
async function renderMailGeneralSettings(){
 const host=el("mailGeneralSettings");if(!host||!isAdmin)return;
 const owner=currentUser?.id,epoch=mailboxPreferenceEpoch;
 // Closing/reopening settings during a save must not replace the pending form or launch a second write.
 if(mailboxPreferenceWrite?.owner===owner&&mailboxPreferenceWrite?.epoch===epoch)return;
 const generation=++mailboxSettingsGeneration;
 const sameSession=()=>isAdmin&&currentUser?.id===owner&&epoch===mailboxPreferenceEpoch;
 const active=()=>sameSession()&&generation===mailboxSettingsGeneration;
 const status=node("p","Consultando preferencias…");status.setAttribute("role","status");host.replaceChildren(status);
 try{if(!await ensureMailboxPreferences()||!active())return;}
 catch(e){if(active()){status.textContent=e.message;const retry=node("button","Reintentar preferencias");retry.type="button";retry.onclick=()=>void renderMailGeneralSettings();host.append(retry);}return;}
 const form=node("form"),heading=node("h3","Preferencias de bandeja"),sizeLabel=node("label","Filas por página"),size=node("select"),groupLabel=node("label"),group=node("input"),keysLabel=node("label"),keys=node("input"),help=node("p","Atajos opcionales, solo con foco en la bandeja y fuera de campos de edición: C redactar, / buscar, R actualizar. Escape conserva su función actual."),save=node("button","Guardar preferencias"),reset=node("button","Restablecer valores");
 size.setAttribute("aria-label","Filas por página");for(const n of [20,30,50]){const option=node("option",String(n));option.value=String(n);size.append(option);}sizeLabel.append(size);
 group.type=keys.type="checkbox";groupLabel.append(group,node("span","Abrir en modo Conversaciones"));keysLabel.append(keys,node("span","Activar atajos de teclado"));save.type="submit";reset.type="button";status.textContent="";
 const fill=p=>{size.value=String(p.page_size);group.checked=p.grouped;keys.checked=p.shortcuts_enabled;};fill(mailboxPreferences);
 reset.onclick=()=>{fill({page_size:30,grouped:false,shortcuts_enabled:false});status.textContent="Valores por defecto preparados. Guardá para aplicar.";};
 form.append(heading,sizeLabel,groupLabel,keysLabel,help,save,reset,status);host.replaceChildren(form);
 form.onsubmit=async e=>{e.preventDefault();if(!active()||save.disabled||mailboxPreferenceWrite)return;
  const write={owner,epoch};mailboxPreferenceWrite=write;
  save.disabled=reset.disabled=size.disabled=group.disabled=keys.disabled=true;status.textContent="Guardando…";
  try{
   const saved=await mailboxService.savePreferences({page_size:Number(size.value),grouped:group.checked,shortcuts_enabled:keys.checked});
   if(!sameSession()||mailboxPreferenceWrite!==write)return;
   const previous=mailboxPreferences;mailboxPreferences=saved;if(previous.grouped!==saved.grouped)mailboxGroupMode=saved.grouped;
   mailboxPage=0;mailboxThreadKey=null;mailboxReturnPage=0;mailboxSelected.clear();
   if(active()){fill(saved);status.textContent="Preferencias guardadas.";}
   if(!el("adminPaneMail")||!el("adminPaneMail").hidden)await loadMailbox();
  }catch(e){if(active())status.textContent=e.message||"No se pudieron guardar las preferencias.";}
  finally{if(mailboxPreferenceWrite===write)mailboxPreferenceWrite=null;if(active())save.disabled=reset.disabled=size.disabled=group.disabled=keys.disabled=false;}
 };
}
async function loadMailbox(){
 if(!isAdmin)return;
 const generation=++mailboxGeneration,root=el("crmMailbox"),owner=currentUser?.id;
 const active=()=>isAdmin&&currentUser?.id===owner&&generation===mailboxGeneration;
 let actionBusy=false;
 root.onkeydown=null;
 try{if(!await ensureMailboxPreferences()||!active())return;}catch(e){if(!active())return;}
 const pageSize=mailboxPreferences?.page_size||30,shortcuts=mailboxPreferences?.shortcuts_enabled===true;
 const nav=node("nav",undefined,"cgaMailboxViews"),controls=node("div",undefined,"cgaMailboxFilters"),bulk=node("div",undefined,"cgaMailboxBulk"),status=node("p","Consultando…"),list=node("div",undefined,"cgaMailboxList"),pagination=node("div",undefined,"cgaMailboxPagination");
 nav.setAttribute("aria-label","Vistas de Comunicaciones");status.setAttribute("role","status");bulk.hidden=true;
 let scheduleReady=false;try{scheduleReady=(await scheduleCall(sb,{action:"capabilities"})).enabled===true;}catch{}
 if(!active())return;
 if(mailboxMode==="scheduled"&&!scheduleReady)mailboxMode="received";
 const canGroup=!["drafts","scheduled","trash"].includes(mailboxMode),grouped=canGroup&&mailboxGroupMode;if(!grouped)mailboxThreadKey=null;const threadKey=mailboxThreadKey;
 if(!mailboxCategoriesCache){try{const catalog=await mailboxService.listCategories();if(!active())return;mailboxCategoriesCache=catalog;}catch(e){if(active()){status.textContent=e.message||"No se pudo cargar la clasificación.";root.replaceChildren(status);}return;}}
 if(!active())return;
 const hasPersonalTags=!["drafts","scheduled"].includes(mailboxMode);if(!hasPersonalTags)mailboxPersonalTag="";
 let personalTagCatalog=[];if(hasPersonalTags){try{personalTagCatalog=await mailboxService.listPersonalTags();if(!active())return;}catch(e){if(active()){status.textContent=e.message;const retry=node("button","Reintentar");retry.type="button";retry.onclick=()=>void loadMailbox();root.replaceChildren(status,retry);}return;}}
 if(mailboxPersonalTag&&!personalTagCatalog.some(t=>t.toLowerCase()===mailboxPersonalTag.toLowerCase())){mailboxPersonalTag="";mailboxThreadKey=null;mailboxPage=0;mailboxSelected.clear();}
 const views=[["received","Recibidos"],["unread","No leídos"],["starred","Destacados"],["archived","Archivados"],["sent","Enviados"],["pending","Pendientes"],["trash","Papelera"],["drafts","Borradores"]];
 if(scheduleReady)views.push(["scheduled","Programados"]);
 for(const [key,label] of views){const b=node("button",label,"cgaMailboxView");b.type="button";b.setAttribute("aria-pressed",String(mailboxMode===key));b.onclick=()=>{mailboxMode=key;if(["sent","scheduled","drafts"].includes(key))mailboxUnassigned=false;if(key==="pending")mailboxCategory="";mailboxThreadKey=null;mailboxReturnPage=0;mailboxPage=0;mailboxSelected.clear();void loadMailbox();};nav.append(b);}
 const account=node("select"),category=node("select"),search=node("input"),searchButton=node("button","Buscar");
 account.setAttribute("aria-label","Filtrar por cuenta corporativa");category.setAttribute("aria-label","Filtrar por categoría");search.type="search";search.maxLength=200;search.placeholder="Buscar remitente, asunto o contenido…";search.setAttribute("aria-label","Buscar en Comunicaciones");search.value=mailboxSearch;searchButton.type="button";
 for(const [value,label] of [["","Todas las cuentas"],...CRM_SENDERS.map(a=>[a,a])]){const option=node("option",label);option.value=value;account.append(option);}
 for(const [value,label] of [["","Todas las categorías"],...mailboxCategoriesCache.map(c=>[c.category_id,c.name])]){const option=node("option",label);option.value=value;category.append(option);}
 account.value=mailboxAccount;category.value=mailboxCategory;category.disabled=mailboxMode==="pending";
 account.onchange=()=>{mailboxAccount=account.value;mailboxThreadKey=null;mailboxReturnPage=0;mailboxPage=0;mailboxSelected.clear();void loadMailbox();};
 category.onchange=()=>{mailboxCategory=category.value;mailboxThreadKey=null;mailboxReturnPage=0;mailboxPage=0;mailboxSelected.clear();void loadMailbox();};
 const unassignedLabel=node("label",undefined,"cgaMailboxUnassigned"),unassigned=node("input"),unassignedText=node("span","Sin solicitud");
 unassigned.type="checkbox";unassigned.checked=mailboxUnassigned;unassigned.disabled=["sent","scheduled","drafts"].includes(mailboxMode);unassigned.onchange=()=>{mailboxUnassigned=unassigned.checked;mailboxThreadKey=null;mailboxReturnPage=0;mailboxPage=0;mailboxSelected.clear();void loadMailbox();};unassignedLabel.append(unassigned,unassignedText);
 searchButton.onclick=()=>{mailboxSearch=search.value.trim();mailboxThreadKey=null;mailboxReturnPage=0;mailboxPage=0;mailboxSelected.clear();void loadMailbox();};
 search.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();searchButton.click();}});
 const compose=node("button","Redactar","cgaMailboxCompose");compose.type="button";compose.onclick=()=>void openMailboxComposer(root);
 const refresh=node("button","Actualizar");refresh.type="button";refresh.onclick=()=>void loadMailbox();
 controls.append(account,category);
 if(hasPersonalTags){
  const tagFilter=node("select");tagFilter.setAttribute("aria-label","Filtrar por etiqueta personal");
  for(const tag of ["",...personalTagCatalog]){const option=node("option",tag||"Todas las etiquetas");option.value=tag;tagFilter.append(option);}
  tagFilter.value=personalTagCatalog.find(t=>t.toLowerCase()===mailboxPersonalTag.toLowerCase())||"";
  tagFilter.onchange=()=>{mailboxPersonalTag=tagFilter.value;mailboxThreadKey=null;mailboxReturnPage=0;mailboxPage=0;mailboxSelected.clear();void loadMailbox();};controls.append(tagFilter);
 }
 controls.append(search,searchButton,unassignedLabel,compose,refresh);
 if(shortcuts){
  compose.setAttribute("aria-keyshortcuts","C");search.setAttribute("aria-keyshortcuts","/");refresh.setAttribute("aria-keyshortcuts","R");
  root.onkeydown=e=>{
   if(!active()||e.defaultPrevented||e.repeat||e.isComposing||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||!root.contains(document.activeElement)||document.querySelector("dialog[open]")||el("mailComposerHost")?.querySelector(".crmGeneralComposer")||el("mailSettingsPanel")?.hidden===false||draftOpening)return;
   if(e.target?.closest?.("input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox]"))return;
   const key=e.key.toLowerCase();
   if(key==="/"){e.preventDefault();search.focus();}
   else if(key==="c"){e.preventDefault();compose.click();}
   else if(key==="r"){e.preventDefault();refresh.click();}
  };
 }
 if(canGroup){
  const toggle=node("button",grouped?"Conversaciones":"Mensajes");toggle.type="button";toggle.setAttribute("aria-label","Agrupar conversaciones");toggle.setAttribute("aria-pressed",String(grouped));
  toggle.onclick=()=>{mailboxGroupMode=!mailboxGroupMode;mailboxThreadKey=null;mailboxReturnPage=0;mailboxPage=0;mailboxSelected.clear();void loadMailbox().then(()=>{if(isAdmin&&currentUser?.id===owner)root.querySelector('[aria-label="Agrupar conversaciones"]')?.focus();});};controls.append(toggle);
  if(threadKey){const back=node("button","Volver a conversaciones");back.type="button";back.onclick=()=>{mailboxThreadKey=null;mailboxPage=mailboxReturnPage;mailboxSelected.clear();void loadMailbox().then(()=>{if(isAdmin&&currentUser?.id===owner)[...root.querySelectorAll("[data-thread-key]")].find(x=>x.dataset.threadKey===threadKey)?.querySelector("button")?.focus();});};controls.append(back);}
 }
 const workspace=node("div",undefined,"cgaMailboxWorkspace"),column=node("div",undefined,"cgaMailboxColumn"),reader=node("section",undefined,"cgaMailboxReader");
 reader.id="cgaMailboxReader";reader.setAttribute("aria-label","Lector de correo");reader.dataset.mailReader="true";
 workspace.dataset.detail="false";workspace.dataset.messageView=String(!["drafts","scheduled"].includes(mailboxMode));
 const placeholder=()=>node("p","Seleccioná un mensaje para leerlo.","cgaMailboxReaderEmpty");
 reader.append(placeholder());column.append(bulk,status,list,pagination);workspace.append(column,reader);root.replaceChildren(nav,controls,workspace);
 let openedButton=null;
 function closeReader(restoreFocus=true){
  if(openedButton)openedButton.setAttribute("aria-expanded","false");
  workspace.dataset.detail="false";reader.replaceChildren(placeholder());
  const previous=openedButton;openedButton=null;if(restoreFocus&&previous?.isConnected)previous.focus();
 }
 function openReader(button,detail,heading){
  if(!active()||!button.isConnected)return;
  if(openedButton)openedButton.setAttribute("aria-expanded","false");
  openedButton=button;button.setAttribute("aria-expanded","true");workspace.dataset.detail="true";
  const back=node("button","Volver a mensajes","cgaMailboxBack");back.type="button";back.onclick=()=>closeReader();
  reader.replaceChildren(back,detail);heading.focus();
 }
 workspace.addEventListener("keydown",e=>{if(e.key==="Escape"&&workspace.dataset.detail==="true"){e.preventDefault();closeReader();}});
 function selectedItems(){return [...mailboxSelected.values()];}
 async function runAction(action,items){
  if(!active()||actionBusy||!items.length||items.length>100)return;actionBusy=true;
  try{await mailboxService.update(action,items);if(!active())return;mailboxSelected.clear();await loadMailbox();}
  catch(e){if(active())notice(e.message||"No se pudo actualizar el mensaje.",true);}finally{actionBusy=false;}
 }
 async function openClassifier(items){
  if(!active()||actionBusy||!items.length||items.length>100||document.querySelector(".cgaMailboxCategoryDialog[open]"))return;
  const hasOutbound=items.some(x=>x.direction==="outbound");
  const initial=(items[0].category_ids||[]).filter(id=>items.every(x=>(x.category_ids||[]).includes(id)));
  const dialog=node("dialog",undefined,"cgaMailboxCategoryDialog"),heading=node("h2","Clasificar mensajes"),copy=node("p","La clasificación es privada y no se agrega al contenido del correo."),picker=createMailCategoryPicker({makeNode:node,categories:mailboxCategoriesCache,initial,min:hasOutbound||items.length>1?1:0,max:3});
  const actions=node("div",undefined,"cgaMailboxDialogActions"),cancel=node("button","Cancelar"),save=node("button","Guardar clasificación"),feedback=node("p","");
  dialog.setAttribute("aria-label","Clasificar mensajes");cancel.type=save.type="button";feedback.setAttribute("role","status");save.disabled=!picker.valid();picker.element.addEventListener("change",()=>{save.disabled=!picker.valid();});
  actions.append(cancel,save);dialog.append(heading,copy,picker.element,feedback,actions);document.body.append(dialog);
  dialog.addEventListener("close",()=>dialog.remove(),{once:true});cancel.onclick=()=>dialog.close();dialog.showModal();
  save.onclick=async()=>{if(!active()||!dialog.isConnected||!dialog.open||actionBusy||!picker.valid())return;actionBusy=true;save.disabled=true;cancel.disabled=true;picker.setDisabled(true);try{await mailboxService.classify(items,picker.value(),mailboxCategoriesCache);if(!active()||!dialog.isConnected)return;dialog.close();mailboxSelected.clear();await loadMailbox();}catch(e){if(active()&&dialog.isConnected){feedback.textContent=e.message||"No se pudo guardar la clasificación.";picker.setDisabled(false);save.disabled=!picker.valid();cancel.disabled=false;}}finally{actionBusy=false;}};
 }
 async function openPersonalTagEditor(item){
  if(!active()||actionBusy||item.deleted_at||document.querySelector(".cgaMailboxPersonalTagDialog[open],.cgaMailboxCategoryDialog[open]"))return;
  const dialog=node("dialog",undefined,"cgaMailboxCategoryDialog cgaMailboxPersonalTagDialog"),heading=node("h2","Etiquetas personales"),copy=node("p","Hasta 8 etiquetas separadas por comas. Solo vos las ves. No se incluyen en el correo ni cambian sus categorías."),field=node("input"),feedback=node("p",""),actions=node("div",undefined,"cgaMailboxDialogActions"),cancel=node("button","Cancelar"),save=node("button","Guardar etiquetas");
  field.type="text";field.maxLength=280;field.value=(item.personal_tags||[]).join(", ");field.setAttribute("aria-label","Etiquetas del mensaje");dialog.setAttribute("aria-label","Etiquetas personales");feedback.setAttribute("role","status");cancel.type=save.type="button";actions.append(cancel,save);dialog.append(heading,copy,field,feedback,actions);document.body.append(dialog);
  dialog.addEventListener("close",()=>dialog.remove(),{once:true});cancel.onclick=()=>dialog.close();dialog.showModal();field.focus();
  save.onclick=async()=>{if(!active()||!dialog.isConnected||!dialog.open||actionBusy)return;actionBusy=true;save.disabled=true;cancel.disabled=true;field.disabled=true;try{await mailboxService.setPersonalTags(item,field.value.trim()?field.value.split(",").map(t=>t.trim()):[]);if(!active()||!dialog.isConnected)return;dialog.close();mailboxSelected.clear();await loadMailbox();}catch(e){if(active()&&dialog.isConnected){feedback.textContent=e.message||"No se pudieron guardar las etiquetas.";save.disabled=false;cancel.disabled=false;field.disabled=false;}}finally{actionBusy=false;}};
 }
 function updateBulk(){
  const items=selectedItems();bulk.replaceChildren();bulk.hidden=!items.length;if(!items.length)return;
  bulk.append(node("span",items.length+" seleccionados","cgaMailboxSelectedCount"));const clear=node("button","Limpiar selección");clear.type="button";clear.onclick=()=>{mailboxSelected.clear();for(const checkbox of list.querySelectorAll("input[type=checkbox]"))checkbox.checked=false;updateBulk();};bulk.append(clear);
  const add=(label,action,disabled=false,reason="")=>{const b=node("button",label);b.type="button";b.disabled=disabled;if(reason)b.title=reason;b.onclick=()=>void runAction(action,items);bulk.append(b);};
  const allInbound=items.every(x=>x.direction==="inbound");
  if(mailboxMode==="trash"){
   const expired=items.some(x=>x.deleted_at&&Date.now()-Date.parse(x.deleted_at)>=7*86400000);
   add("Restaurar","restore",expired,"El plazo de restauración de siete días venció.");
  }else{
   if(allInbound)add(items.every(x=>x.read_at)?"Marcar no leídos":"Marcar leídos",items.every(x=>x.read_at)?"unread":"read");
   add(items.every(x=>x.starred_at)?"Quitar destacados":"Destacar",items.every(x=>x.starred_at)?"unstar":"star");
   add(mailboxMode==="archived"?"Desarchivar":"Archivar",mailboxMode==="archived"?"unarchive":"archive");
   const unresolved=items.some(x=>x.direction==="outbound"&&["pending","uncertain"].includes(x.status));
   add("Papelera","trash",unresolved,"No se pueden mover envíos pendientes o inciertos a papelera.");
   const classify=node("button","Clasificar");classify.type="button";classify.onclick=()=>void openClassifier(items);bulk.append(classify);
  }
 }
 if(mailboxMode==="drafts"){
  try{const store=createDraftStore({sb,actor:()=>isAdmin?currentUser?.id:null,accounts:CRM_SENDERS}),draft=await store.load();if(!active())return;
   const term=mailboxSearch.toLocaleLowerCase("es"),matches=draft&&(!mailboxAccount||draft.sender===mailboxAccount)&&(!mailboxCategory||(draft.categories||["general"]).includes(mailboxCategory))&&(!term||[draft.subject,draft.sender,draft.to,sentText(draft.source||"")].some(x=>String(x||"").toLocaleLowerCase("es").includes(term)));
   status.textContent=matches?"1 borrador guardado":draft?"0 borradores coincidentes":"Sin borradores";
   if(matches){const card=node("article",undefined,"crmMailItem cgaMailboxDraft");card.append(node("strong",draft.subject||"Sin asunto"),node("p","Para: "+(draft.to||"Sin destinatario")),node("small","De: "+(draft.sender||"Cuenta sin elegir")+" · Guardado en este usuario"));const open=node("button","Abrir borrador");open.type="button";open.onclick=()=>void openMailboxComposer(root);card.append(open);list.append(card);}
   else list.append(node("p",draft?"No hay borradores que coincidan con los filtros.":"No hay borradores guardados."));
  }catch(e){if(active())status.textContent=e.message||"No se pudo consultar el borrador.";}
  return;
 }
 if(mailboxMode==="scheduled"){
  try{const result=await scheduleCall(sb,{action:"list"});if(!active())return;
   const capabilities=await scheduleCall(sb,{action:"capabilities"}).catch(()=>({}));if(!active())return;
   const term=mailboxSearch.toLocaleLowerCase("es"),items=(result.items||[]).filter(m=>(!mailboxAccount||m.sender===mailboxAccount)&&(!mailboxCategory||(m.categories||["general"]).includes(mailboxCategory))&&(!term||[m.subject,m.sender,m.recipient].some(x=>String(x||"").toLocaleLowerCase("es").includes(term))));
   status.textContent=items.length+" correos programados e históricos (hasta 100)";
   const labels={scheduled:"Programado",dispatching:"Procesando",accepted:"Aceptado",failed:"Fallido",uncertain:"Sin confirmar",cancelled:"Cancelado"};
   // CC/CCO addresses are fetched only for explicit owner detail.
   const hasGroups=m=>m.has_recipient_groups===true||Boolean(m.recipient_groups);
   const detailFor=async m=>{const r=await scheduleCall(sb,{action:"lookup",id:m.id});const d=r.items?.[0];if(r.status!=="ok"||!d||d.id!==m.id||d.status!==m.status||d.scheduled_at!==m.scheduled_at||d.recipient!==m.recipient||!d.recipient_groups)throw Error("Los destinatarios cambiaron o no se pudo comprobar el detalle. Actualizá Programados.");return d;};
   for(const m of items){const card=node("article",undefined,"crmMailItem");card.append(node("strong",m.subject||"Sin asunto"),node("p","De: "+m.sender+"\n"+("Para: "+m.recipient),"cgaRecipientRoute"),node("small",new Date(m.scheduled_at).toLocaleString("es-PE",{timeZoneName:"short"})+" · "+(labels[m.status]||m.status)));const scheduledTags=node("div",undefined,"cgaMailboxTags");for(const id of m.categories||["general"]){const cat=mailboxCategoriesCache.find(x=>x.category_id===id);scheduledTags.append(node("span",cat?.name||id,"cgaMailboxTag"));}card.append(scheduledTags);
    if(hasGroups(m)){const reveal=node("button","Ver destinatarios");reveal.type="button";reveal.setAttribute("aria-expanded","false");const detail=node("p","","cgaRecipientRoute");detail.hidden=true;reveal.onclick=async()=>{if(!detail.hidden){detail.textContent="";detail.hidden=true;reveal.textContent="Ver destinatarios";reveal.setAttribute("aria-expanded","false");return;}const actor=currentUser?.id;reveal.disabled=true;try{const item=await detailFor(m);if(!active()||currentUser?.id!==actor)return;detail.textContent=recipientConfirmation(item.recipient,item.recipient_groups);detail.hidden=false;reveal.textContent="Ocultar destinatarios";reveal.setAttribute("aria-expanded","true");}catch(e){if(active())notice(e.message,true);}finally{reveal.disabled=false;}};card.append(reveal,detail);}
    if(m.status==="scheduled"){const actions=[["reschedule","Cambiar fecha"],["cancel","Cancelar envío"]];if(capabilities.schedule_actions===true)actions.push(["recover_draft","Recuperar como borrador"],["send_now","Enviar ahora"]);for(const [action,label] of actions){const b=node("button",label);b.type="button";b.onclick=async()=>{const actor=currentUser?.id;b.disabled=true;try{let when=null;if(action==="reschedule"){when=await askSchedule(m.scheduled_at);if(!when)return;}else{if(action==="recover_draft"&&(draftOpening||el("mailComposerHost")?.querySelector(".crmGeneralComposer")))throw Error("Cerrá el borrador actual antes de recuperar otro.");const detail=action==="send_now"&&hasGroups(m)?await detailFor(m):null;if(!active()||currentUser?.id!==actor)return;const question=action==="send_now"?"¿Adelantar este envío? Se procesará en el próximo ciclo de la cola.\n"+(detail?recipientConfirmation(detail.recipient,detail.recipient_groups):"Para: "+m.recipient):action==="recover_draft"?"¿Cancelar la programación y recuperar el contenido como borrador? No se reemplazará otro borrador.":"¿Cancelar este correo programado?";if(!await window.CGADialog.confirm(question))return;}if(!active()||currentUser?.id!==actor)return;const r=await scheduleCall(sb,{action,id:m.id,...(when?{scheduled_at:when}:{}),expected_at:m.scheduled_at});if(!active())return;const errors={draft_exists:"Ya existe un borrador. No se canceló el correo programado.",unsupported_draft:"No se puede recuperar este formato sin pérdida. El correo sigue programado.",invalid_files:"Un adjunto no está disponible o no está verificado. El correo sigue programado.",schedule_disabled:"Programación deshabilitada.",multi_recipient_disabled:"El envío múltiple está deshabilitado. El correo sigue programado.",conflict:"Ya existe una reserva para este correo."};if(!["scheduled","cancelled","queued_now","recovered"].includes(r.status))throw Error(errors[r.status]||"El correo ya no está pendiente o la operación no fue confirmada.");if(r.status==="recovered"){notice("Borrador recuperado. Programación cancelada.");mailboxMode="drafts";await loadMailbox();if(isAdmin&&currentUser?.id===actor)await openMailboxComposer(root);}else{notice(r.status==="queued_now"?"Envío adelantado. Pendiente de procesamiento por la cola.":action==="cancel"?"Programación cancelada.":"Fecha actualizada.");await loadMailbox();}}catch(e){if(active())notice(e.message,true);}finally{b.disabled=false;}};card.append(b);}}
    list.append(card);
   }
   if(!items.length)list.append(node("p","No hay correos programados."));
  }catch(e){if(generation===mailboxGeneration)status.textContent=e.message;}
  return;
 }
 if(!["received","unread","starred","archived","sent","pending","trash"].includes(mailboxMode))mailboxMode="received";
 const offset=mailboxPage*pageSize;
 try{
  const result=await mailboxService.list({view:mailboxMode,account:mailboxAccount||null,category:mailboxCategory||null,unassigned:mailboxUnassigned,search:mailboxSearch,limit:pageSize,offset,grouped,threadKey,personal:hasPersonalTags,tag:mailboxPersonalTag||null});
  if(!active())return;
  status.textContent=result.total+(grouped&&!threadKey?" conversaciones":threadKey?" mensajes de esta conversación":" mensajes");
  for(const m of result.items){
   if(grouped&&!threadKey){
    const card=node("article",undefined,"crmMailItem crmConversationItem cgaMailboxMessage");card.dataset.threadKey=m.thread_key;card.dataset.unread=String(m.matching_unread>0);
    const main=node("div",undefined,"cgaMailboxMessageMain"),open=node("button",undefined,"cgaMailboxOpen");open.type="button";open.setAttribute("aria-label","Abrir conversación: "+(m.subject||"Sin asunto"));open.append(node("strong",m.subject||"Sin asunto"));main.append(open,node("p",m.matching_count+" mensajes coincidentes"+(m.matching_unread?" · "+m.matching_unread+" no leídos":"")),node("small",new Date(m.created_at).toLocaleString("es-PE")));card.append(main);list.append(card);
    open.onclick=()=>{if(!active())return;mailboxReturnPage=mailboxPage;mailboxThreadKey=m.thread_key;mailboxPage=0;mailboxSelected.clear();void loadMailbox().then(()=>{if(isAdmin&&currentUser?.id===owner)[...root.querySelectorAll("button")].find(x=>x.textContent==="Volver a conversaciones")?.focus();});};continue;
   }
   const id=m.message_id,direction=m.direction,item={...m,id},card=node("article",undefined,"crmMailItem crmConversationItem cgaMailboxMessage");
   card.dataset.direction=direction;card.dataset.unread=String(direction==="inbound"&&!m.read_at);card.dataset.archived=String(Boolean(m.archived_at));card.dataset.deleted=String(Boolean(m.deleted_at));
   const row=node("div",undefined,"cgaMailboxMessageTop"),check=node("input"),main=node("div",undefined,"cgaMailboxMessageMain"),actions=node("div",undefined,"cgaMailboxMessageActions");
   check.type="checkbox";check.checked=mailboxSelected.has(direction+":"+id);check.setAttribute("aria-label","Seleccionar mensaje "+(m.subject||"Sin asunto"));check.onchange=()=>{const key=direction+":"+id;if(!active())return;if(check.checked){if(!mailboxSelected.has(key)&&mailboxSelected.size>=100){check.checked=false;notice("Máximo 100 mensajes por operación.",true);return;}mailboxSelected.set(key,item);}else mailboxSelected.delete(key);updateBulk();};
   const subject=node("strong",m.subject||"Sin asunto"),route=node("p",direction==="outbound"?"De: "+m.sender+" · Para: "+m.recipient:"De: "+m.sender+" · Para: "+(m.recipients||[]).join(", ")),date=node("small",new Date(m.created_at).toLocaleString("es-PE")+" · "+(direction==="outbound"?({accepted:"Aceptado",failed:"Fallido",pending:"Pendiente",uncertain:"Sin confirmar"}[m.status]||m.status):m.read_at?"Leído":"Nuevo"));
   const open=node("button",undefined,"cgaMailboxOpen"),quick=node("div",undefined,"cgaMailboxQuick"),detail=node("article",undefined,"cgaMailboxDetail"),heading=node("h3",m.subject||"Sin asunto");
   open.type="button";open.setAttribute("aria-label","Abrir mensaje: "+(m.subject||"Sin asunto"));open.setAttribute("aria-controls",reader.id);open.setAttribute("aria-expanded","false");open.append(subject);heading.tabIndex=-1;
   main.append(open,route,date);row.append(check,main,quick);card.append(row);
   const readerRoute=route.cloneNode(true),readerDate=date.cloneNode(true);detail.append(heading,readerRoute,readerDate,actions);
   open.onclick=()=>{
    openReader(open,detail,heading);
    if(direction==="outbound")void outboundRecipientText(sb,id).then(text=>{if(active()&&detail.isConnected&&text){readerRoute.classList.add("cgaRecipientRoute");readerRoute.textContent="De: "+m.sender+"\n"+text;}}).catch(()=>{if(active()&&detail.isConnected)readerRoute.title="Detalle de destinatarios adicionales no disponible.";});
   };
   const tags=node("div",undefined,"cgaMailboxTags");for(const name of m.category_names||[])tags.append(node("span",name,"cgaMailboxTag"));if(direction==="inbound"&&!(m.category_ids||[]).length)tags.append(node("span","Sin clasificar","cgaMailboxTag cgaMailboxTagMuted"));if(tags.childNodes.length)card.append(tags);
   if(tags.childNodes.length)detail.append(tags.cloneNode(true));
   if(m.personal_tags?.length){const personalTags=node("div",undefined,"cgaMailboxTags");personalTags.setAttribute("aria-label","Etiquetas personales");for(const tag of m.personal_tags)personalTags.append(node("span",tag,"cgaMailboxTag cgaMailboxTagMuted"));card.append(personalTags);detail.append(personalTags.cloneNode(true));}
   const content=node("div",undefined,"cgaMailboxContent");content.append(node("p",direction==="outbound"?sentText(m.body):m.body,"crmMailBody"));detail.append(content);
   const addAction=(label,action,disabled=false,reason="")=>{const b=node("button",label,"cgaMailboxAction");b.type="button";b.title=reason||label;b.setAttribute("aria-label",label);b.disabled=disabled;b.onclick=()=>void runAction(action,[{direction,id}]);actions.append(b);};
   if(!m.deleted_at&&(direction==="inbound"||m.status==="accepted")){
    const threadButton=node("button","Ver conversación","cgaMailboxAction"),threadPanel=node("section",undefined,"cgaMailboxContent");
    threadButton.type="button";threadButton.setAttribute("aria-expanded","false");threadPanel.hidden=true;threadPanel.setAttribute("aria-label","Mensajes relacionados");detail.append(threadPanel);
    threadButton.onclick=async()=>{
     if(!active()||!detail.isConnected)return;
     if(!threadPanel.hidden){threadPanel.hidden=true;threadButton.setAttribute("aria-expanded","false");return;}
     threadPanel.hidden=false;threadButton.setAttribute("aria-expanded","true");threadButton.disabled=true;
     const feedback=node("p","Consultando conversación…");feedback.setAttribute("role","status");threadPanel.replaceChildren(feedback);
     try{
      const thread=await mailboxService.thread(direction,id);
      if(!active()||!detail.isConnected)return;
      feedback.textContent=thread.total?thread.total+" mensajes relacionados"+(thread.total>thread.items.length?" (mostrando los "+thread.items.length+" más recientes)":""):"No hay otros mensajes vinculados.";
      for(const related of thread.items){
       const entry=node("article",undefined,"cgaMailboxDetail");
       entry.append(node("strong",related.subject||"Sin asunto"),node("small",(related.direction==="inbound"?"Recibido":"Enviado")+" · "+new Date(related.created_at).toLocaleString("es-PE")),node("p","De: "+related.sender),node("p",related.preview||"","crmMailBody"));
       threadPanel.append(entry);
      }
     }catch(e){if(active()&&detail.isConnected)feedback.textContent=e.message||"Conversación no disponible.";}
     finally{threadButton.disabled=false;}
    };actions.append(threadButton);
   }
   if(!m.deleted_at){
    const star=node("button",m.starred_at?"★":"☆","cgaMailboxAction cgaMailboxStar");star.type="button";star.dataset.cgaIconOnly="star";star.setAttribute("aria-label",m.starred_at?"Quitar destacado":"Destacar mensaje");star.setAttribute("aria-pressed",String(Boolean(m.starred_at)));star.title=star.getAttribute("aria-label");star.onclick=()=>void runAction(m.starred_at?"unstar":"star",[{direction,id}]);quick.append(star);
    addAction(m.archived_at?"Desarchivar":"Archivar",m.archived_at?"unarchive":"archive");
    const unresolved=direction==="outbound"&&["pending","uncertain"].includes(m.status);
    addAction("Papelera","trash",unresolved,unresolved?"No se puede mover a papelera mientras el resultado de entrega no esté resuelto.":"");
    if(direction==="inbound")addAction(m.read_at?"No leído":"Leído",m.read_at?"unread":"read");
    const classify=node("button","Clasificar","cgaMailboxAction");classify.type="button";classify.onclick=()=>void openClassifier([{...item,direction,id}]);actions.append(classify);
    const editTags=node("button","Etiquetas","cgaMailboxAction");editTags.type="button";editTags.onclick=()=>void openPersonalTagEditor(item);actions.append(editTags);
   }else{const expired=Date.now()-Date.parse(m.deleted_at)>=7*86400000;addAction(expired?"Expirado":"Restaurar","restore",expired,expired?"El plazo de restauración de siete días venció.":"");}
   if(!m.deleted_at&&(direction==="inbound"||m.status==="accepted")){
    const forward=node("button","Reenviar","cgaMailboxAction");forward.type="button";forward.onclick=async()=>{
     if(!active())return;forward.disabled=true;try{
      if(draftOpening||el("mailComposerHost")?.querySelector(".crmGeneralComposer"))throw Error("Ya hay un borrador abierto; no se reemplazará.");
      const sender=CRM_SENDERS.includes(m.sender)?m.sender:CRM_SENDERS.find(a=>(m.recipients||[]).includes(a))||CRM_SENDERS[0];
      const prepared=await prepareForwardDraft(m,{sender,loadInboundFiles:async id=>{const r=await sb.from("portfolio_crm_inbound_attachments").select("file_id").eq("inbound_id",id).limit(8);if(r.error)throw Error("No se pudieron consultar los adjuntos.");return r.data||[];},selectAttachment:id=>mailLibrary.selectAttachment(id)});
      if(!active())return;
      const msg="Se abrirá un borrador nuevo con el texto del original y sus adjuntos verificados. No se copiarán sus destinatarios ni se enviará automáticamente."+(prepared.inline?" Las imágenes inline se conservarán como adjuntos.":"");
      if(!await window.CGADialog.confirm(msg)||!active())return;await openMailboxComposer(root,null,prepared.draft);
     }catch(e){if(active())notice(e.message,true);}finally{forward.disabled=false;}
    };actions.append(forward);
   }
   if(direction==="inbound"){
    if(!m.deleted_at){const respond=node("button","Responder","cgaMailboxAction");respond.type="button";respond.onclick=()=>{if(active())void openMailboxComposer(root,{id,sender:m.sender,recipients:m.recipients,subject:m.subject});};actions.append(respond);}
    detail.append(node("small",m.lead_id?"Solicitud asociada por ruta o correo coincidente. Identidad no verificada.":"Sin solicitud asociada. Identidad no verificada."));
    if(m.body_limited)detail.append(node("p","Contenido parcial. Revisar el original en Resend."));
    if(m.attachment_count){
     const attachments=node("div",undefined,"cgaMailboxAttachments"),load=node("button","Ver adjuntos ("+m.attachment_count+")");load.type="button";attachments.append(load);detail.append(attachments);
     load.onclick=async()=>{
      const actor=currentUser?.id,active=()=>isAdmin&&currentUser?.id===owner&&currentUser?.id===actor&&generation===mailboxGeneration&&attachments.isConnected;if(!active())return;load.disabled=true;
      try{
       const result=await sb.from("portfolio_crm_inbound_attachments").select("file_id").eq("inbound_id",id).order("created_at",{ascending:true}).limit(8);if(!active())return;if(result.error)throw Error("No se pudieron consultar los adjuntos.");
       const rows=await Promise.all((result.data||[]).map(x=>mailLibrary.get(x.file_id)));if(!active())return;attachments.replaceChildren(load);
       if(rows.length<m.attachment_count)attachments.append(node("p","Hay adjuntos aún no disponibles en CGA. Revisar el original en Resend."));
       for(const fileRow of rows){const part=node("div"),label=node("span",fileRow.name+" · "+Math.ceil(fileRow.size/1024)+" KB · "+({pending:"En cuarentena",infected:"Bloqueado",error:"Error de análisis",clean:"Disponible"}[fileRow.scan_status]||"Sin verificar"));part.append(label);
        if(fileRow.scan_status==="clean"){const download=node("button","Descargar");download.type="button";download.onclick=async()=>{download.disabled=true;try{const file=await mailLibrary.download(fileRow.id);if(!active())return;const url=URL.createObjectURL(file.blob);try{const a=document.createElement("a");a.href=url;a.download=file.name;document.body.append(a);try{a.click();}finally{a.remove();}}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}catch{if(active())notice("No se pudo descargar el archivo verificado.",true);}finally{if(active())download.disabled=false;}};part.append(download);}
        attachments.append(part);
       }
       load.textContent="Actualizar adjuntos";
      }catch{if(active())attachments.replaceChildren(load,node("p","Adjuntos no disponibles. Revisar el original en Resend."));}finally{if(active())load.disabled=false;}
     };
    }
   }
   list.append(card);
  }
  if(!result.items.length&&mailboxPage>0){mailboxPage=Math.max(0,Math.ceil(result.total/pageSize)-1);await loadMailbox();return;}
  if(!result.items.length)list.append(node("p",threadKey?"Esta conversación ya no tiene mensajes coincidentes. Volvé a conversaciones.":mailboxMode==="pending"?"No hay mensajes pendientes de clasificación.":"No hay mensajes en esta vista."));
  for(const [label,delta,disabled] of [["Anterior",-1,mailboxPage===0],["Siguiente",1,offset+pageSize>=result.total]]){const b=node("button",label);b.type="button";b.disabled=disabled;b.onclick=()=>{mailboxPage+=delta;void loadMailbox();};pagination.append(b);}
  updateBulk();
 }catch(e){if(generation===mailboxGeneration)status.textContent=e.message||"No se pudo consultar Comunicaciones.";}
}
async function openMailboxComposer(root,message=null,seed=null){
 root=el("mailComposerHost");
 if(!isAdmin)return;
 if(root.querySelector(".crmGeneralComposer")){if(seed){notice("Ya hay un borrador abierto; no se reemplazó.",true);return;}const existing=root.querySelector(".crmGeneralComposer");existing.dataset.minimized="false";existing.querySelector(".cgaComposerMin").setAttribute("aria-expanded","true");existing.querySelector("input:not(:disabled),select:not(:disabled)")?.focus();return;}
 if(draftOpening)return;draftOpening=true;const composeActor=currentUser?.id;
 let store,saved=null,categoryOptions=[],multiReady=false,preferredSender=CRM_SENDERS[0];try{
  store=createDraftStore({sb,actor:()=>isAdmin?currentUser?.id:null,accounts:CRM_SENDERS});saved=await store.load();try{categoryOptions=mailboxCategoriesCache||await loadMailCategories(sb);mailboxCategoriesCache=categoryOptions;}catch{categoryOptions=[];}
  if(!isAdmin||currentUser?.id!==composeActor)return;
  if(saved?.attempt){
   const prior=await sb.from("portfolio_crm_mail").select("status").eq("id",saved.attempt).eq("actor_id",composeActor).maybeSingle();
   if(!isAdmin||currentUser?.id!==composeActor)return;
   if(!prior.error&&prior.data?.status==="accepted"){await store.remove();saved=null;notice("El envío anterior fue aceptado; se liberó su borrador.");}
   else if(!prior.error&&prior.data?.status==="failed"){saved={...saved,attempt:null};await store.save(saved);}
   else if(!prior.error&&!prior.data){let scheduled;try{scheduled=(await scheduleCall(sb,{action:"lookup",id:saved.attempt})).items?.[0];}catch{}
    if(!isAdmin||currentUser?.id!==composeActor)return;
    if(scheduled&&["scheduled","dispatching","accepted"].includes(scheduled.status)){await store.remove();saved=null;notice("La programación anterior está registrada; se liberó su borrador.");}
    else if(scheduled&&["failed","cancelled"].includes(scheduled.status)){saved={...saved,attempt:null};await store.save(saved);}
   }
  }
  if(seed){if(saved)throw Error("Ya existe un borrador guardado. No se reemplazó.");await store.save(seed);saved=seed;}
  multiReady=await mailRecipientCapability(sb);if(!isAdmin||currentUser?.id!==composeActor)return;
  if(!message&&!saved){try{preferredSender=await profileStore.preferredSender();}catch{/* Keep existing default if preferences are unavailable. */}if(!isAdmin||currentUser?.id!==composeActor)return;}
  if(saved){if(saved.reply){const r=await sb.from("portfolio_crm_inbound").select("id,sender,recipients,subject").eq("id",saved.reply).maybeSingle();if(r.error||!r.data)throw Error("No se encontró el mensaje original del borrador.");message=r.data;}else message=null;}
 }catch(error){if(isAdmin&&currentUser?.id===composeActor)notice(error.message||"No se pudo recuperar el borrador.",true);return;}finally{draftOpening=false;}
 if(!isAdmin||currentUser?.id!==composeActor||root.querySelector(".crmGeneralComposer"))return;
 const form=node("form",undefined,"crmReplyEditor crmGeneralComposer cgaFloatingComposer"),heading=node("h3",message?"Responder":"Nuevo correo");form.dataset.minimized="false";form.dataset.maximized="false";const header=node("div",undefined,"cgaComposerHeader");const tools=node("div",undefined,"cgaComposerTools");function tool(label,icon,cls){const b=node("button",icon,cls);b.type="button";b.title=label;b.setAttribute("aria-label",label);return b;}const min=tool("Minimizar o restaurar","−","cgaComposerMin"),max=tool("Maximizar o restaurar","⤢","cgaComposerMax"),close=tool("Cerrar compositor","×","cgaComposerClose");min.dataset.cgaIconOnly="minimize";max.dataset.cgaIconOnly="maximize";close.dataset.cgaIconOnly="close";min.setAttribute("aria-expanded","true");max.setAttribute("aria-pressed","false");tools.append(min,max,close);header.append(heading,tools);min.onclick=()=>{const v=form.dataset.minimized!=="true";form.dataset.minimized=String(v);min.setAttribute("aria-expanded",String(!v));};max.onclick=()=>{const v=form.dataset.maximized!=="true";form.dataset.maximized=String(v);form.dataset.minimized="false";min.setAttribute("aria-expanded","true");max.setAttribute("aria-pressed",String(v));};
 const {select:sender,locked}=crmSenderChoice(node,message);
 if(!message&&!saved)sender.value=preferredSender;
 const to=node("input"),subject=node("input"),body=node("textarea");
 to.type="email";to.required=true;to.maxLength=254;to.value=message?.sender||"";to.readOnly=Boolean(message);
 subject.required=true;subject.maxLength=180;subject.value=message?(/^re:/i.test(message.subject)?message.subject:"Re: "+message.subject).slice(0,180):"";
 body.required=true;body.maxLength=5000;body.rows=8;
 function field(label,control){const wrap=node("div",undefined,"crmField"),lab=node("label",label);control.id="mail-"+crypto.randomUUID();lab.htmlFor=control.id;wrap.append(lab,control);return wrap;}
 const submit=node("button","Enviar","cgaComposerSend");submit.type="submit";
 const schedule=node("button","Programar","cgaComposerSchedule");schedule.type="button";schedule.hidden=true;let scheduleAt=null,scheduleMultiReady=false;
 const cancel=tool("Descartar correo","","cgaComposerDiscard");const trash=document.createElementNS("http://www.w3.org/2000/svg","svg"),trashPath=document.createElementNS(trash.namespaceURI,"path");trash.setAttribute("viewBox","0 0 24 24");trash.setAttribute("aria-hidden","true");trashPath.setAttribute("d","M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v6m4-6v6");trashPath.setAttribute("fill","none");trashPath.setAttribute("stroke","currentColor");trashPath.setAttribute("stroke-width","1.7");trashPath.setAttribute("stroke-linecap","round");trashPath.setAttribute("stroke-linejoin","round");trash.append(trashPath);cancel.append(trash);cancel.dataset.cgaIconOnly="trash";close.onclick=()=>{form.dataset.minimized="true";min.setAttribute("aria-expanded","false");void flushDraft();};
 const status=node("p",message&&!locked?"Seleccioná la identidad desde la cual querés responder.":"");status.setAttribute("role","status");
 const format=attachMailFormat(body,{richVersion:2,assetLibrary:mailLibrary,shareDownloads:"cloudflare",signatureProvider:()=>signatureStore.snapshot(),sender,manageSignatures:done=>signatureManager.open(done)});
 const categoryPicker=categoryOptions.length?createMailCategoryPicker({makeNode:node,categories:categoryOptions,initial:saved?.categories||["general"],min:1,max:3}):null;
 const recipientControls=createRecipientControls({makeNode:node,enabled:multiReady,initial:saved?.recipient_fields,primary:()=>to.value});
 const composerBody=node("div",undefined,"cgaComposerBody"),footer=node("div",undefined,"cgaComposerFooter");composerBody.append(field("De",sender),field("Para",to),recipientControls.element,field("Asunto",subject));if(categoryPicker)composerBody.append(categoryPicker.element);else{status.textContent="No se pudo cargar la clasificación; el borrador puede guardarse, pero no enviarse.";submit.disabled=true;schedule.disabled=true;}composerBody.append(format.element,body);footer.append(submit,schedule,cancel,status);form.append(header,composerBody,footer);
 let attemptId=saved?.attempt||null,recoveredAttempt=Boolean(attemptId),sending=false,disposed=false,queue=Promise.resolve(),lastState="",saveError=false;
 const draftStatus=node("small","","cgaDraftStatus");header.insertBefore(draftStatus,tools);
 if(saved){if(!locked)sender.value=saved.sender;sender.dispatchEvent(new Event("change"));if(!message)to.value=saved.to;subject.value=saved.subject;if(!format.restoreDraft(saved))status.textContent="La firma anterior ya no está disponible; revisala antes de enviar.";}
 function snapshot(){const multi=recipientControls.hasInput();return {v:multi?2:1,sender:sender.value,to:to.value,...(multi?{recipient_fields:recipientControls.draftFields()}:{}),subject:subject.value,categories:categoryPicker?.value()||saved?.categories||["general"],...format.draftState(),reply:message?.id||null,attempt:attemptId};}
 try{lastState=JSON.stringify(snapshot());}catch{draftDirty=true;}
 // Serialize saves and never reuse a stale CAS version from another tab.
 function flushDraft(force=false){const task=async()=>{if(disposed||!form.isConnected||!isAdmin||currentUser?.id!==composeActor)return false;if(sending&&!force)return true;try{const value=snapshot(),key=JSON.stringify(value);if(key!==lastState||force||saveError){await store.save(value);lastState=key;saveError=false;}draftDirty=JSON.stringify(snapshot())!==lastState;draftStatus.textContent=draftDirty?"Cambios pendientes":"Borrador guardado";return true;}catch(e){draftDirty=true;saveError=true;draftStatus.textContent="No guardado";status.textContent=e.message||"No se pudo guardar el borrador.";return false;}};const pending=queue.then(task,task);queue=pending.catch(()=>false);return pending;}
 function dispose(){disposed=true;observer.disconnect();clearInterval(timer);if(activeDraftFlush===flushDraft)activeDraftFlush=null;draftDirty=false;form.remove();}
 let autosaving=false;const timer=setInterval(async()=>{if(!form.isConnected){observer.disconnect();clearInterval(timer);return;}if(!sending&&!autosaving){autosaving=true;try{await flushDraft();}finally{autosaving=false;}}},800);activeDraftFlush=flushDraft;
 const changed=()=>{draftDirty=true;draftStatus.textContent="Guardando…";};form.addEventListener("input",changed);const observer=new MutationObserver(changed);observer.observe(format.editor,{childList:true,characterData:true,attributes:true,subtree:true});form.addEventListener("change",()=>{draftDirty=true;});
 cancel.onclick=async()=>{if(sending||attemptId){status.textContent="Consultá Enviados antes de descartar un intento no confirmado.";return;}if(!await window.CGADialog.confirm("¿Descartar este borrador?",{danger:true}))return;sending=true;try{await queue;await store.remove();dispose();}catch(e){status.textContent=e.message;sending=false;}};
 if(recoveredAttempt){format.lock(true);recipientControls.setDisabled(true);sender.disabled=to.disabled=subject.disabled=submit.disabled=true;status.textContent="Envío anterior no confirmado. No se reintentará automáticamente.";const reconcile=tool("Consultar estado","Consultar estado","cgaDraftReconcile");footer.insertBefore(reconcile,status);reconcile.onclick=async()=>{reconcile.disabled=true;try{const r=await sb.from("portfolio_crm_mail").select("status").eq("id",attemptId).eq("actor_id",composeActor).maybeSingle();if(!isAdmin||currentUser?.id!==composeActor||!form.isConnected)return;if(r.error)throw Error("No se pudo comprobar el estado.");if(r.data?.status==="accepted"){await queue;await store.remove();dispose();notice("Envío anterior aceptado; borrador liberado.");}else if(r.data?.status==="failed"){attemptId=null;if(!await flushDraft(true))throw Error("No se pudo guardar la reconciliación.");recoveredAttempt=false;reconcile.remove();sender.disabled=locked;to.disabled=subject.disabled=submit.disabled=false;recipientControls.setDisabled(false);format.lock(false);status.textContent="Envío anterior fallido. Podés editar y enviar de nuevo.";}else status.textContent="Aún no hay resultado definitivo. No se reenviará.";}catch(e){status.textContent=e.message;}finally{reconcile.disabled=false;}};}
 scheduleCall(sb,{action:"capabilities"}).then(r=>{if(!disposed&&isAdmin&&currentUser?.id===composeActor){scheduleMultiReady=r.multi_recipient===true;if(r.enabled===true)schedule.hidden=false;}}).catch(()=>{});
 schedule.onclick=async()=>{if(sending||attemptId||recoveredAttempt||!isAdmin||!form.reportValidity())return;if(!categoryPicker?.valid()){status.textContent="Seleccioná entre una y tres categorías antes de programar.";return;}const actor=currentUser?.id;schedule.disabled=true;try{const when=await askSchedule();if(!when||disposed||!form.isConnected||!isAdmin||actor!==currentUser?.id)return;scheduleAt=when;form.requestSubmit();}finally{if(!sending)schedule.disabled=false;}};
 form.addEventListener("submit",async e=>{
  e.preventDefault();const when=scheduleAt;scheduleAt=null;if(submit.disabled||sending||recoveredAttempt||!isAdmin||!CRM_SENDERS.includes(sender.value)||when&&attemptId)return;if(!categoryPicker?.valid()){status.textContent="Seleccioná entre una y tres categorías antes de enviar.";return;}if(format.isFileBusy()){status.textContent="Terminá la carga del archivo antes de enviar.";return;}let extras;try{extras=recipientControls.values();if(when&&hasRecipientExtras(extras)&&!scheduleMultiReady)throw Error("La programación múltiple no está habilitada.");}catch(error){status.textContent=error.message;return;}const multi=hasRecipientExtras(extras);submit.disabled=true;schedule.disabled=true;sending=true;recipientControls.setDisabled(true);
  const from=sender.value;format.lock(true);categoryPicker.setDisabled(true);sender.disabled=true;cancel.disabled=true;to.disabled=true;subject.disabled=true;body.disabled=true;
  let mailPayload;try{mailPayload=await format.filesPayload();}catch(error){status.textContent=error.message||"Revisá el mensaje y sus archivos.";if(!attemptId){format.lock(false);categoryPicker.setDisabled(false);sender.disabled=locked;cancel.disabled=false;to.disabled=false;subject.disabled=false;body.disabled=false;}submit.disabled=false;schedule.disabled=false;sending=false;recipientControls.setDisabled(Boolean(attemptId));return;}
  if(!isAdmin||currentUser?.id!==composeActor||!form.isConnected)return;
  try{
   if(!await window.CGADialog.confirm((when?"¿Programar este correo para "+new Date(when).toLocaleString("es-PE",{timeZoneName:"short"})+"?":"¿Enviar este correo desde "+from+"?")+"\n"+recipientConfirmation(to.value,extras))){if(!attemptId){sender.disabled=locked;categoryPicker.setDisabled(false);to.disabled=false;subject.disabled=false;body.disabled=false;format.lock(false);}return;}
   if(!isAdmin||currentUser?.id!==composeActor||!form.isConnected)return;
   const previousAttempt=attemptId;attemptId=attemptId||crypto.randomUUID();if(!await flushDraft(true)){attemptId=previousAttempt;if(!attemptId){sender.disabled=locked;to.disabled=false;subject.disabled=false;body.disabled=false;format.lock(false);}return;}if(!isAdmin||currentUser?.id!==composeActor||!form.isConnected)return;cancel.disabled=true;to.disabled=true;subject.disabled=true;body.disabled=true;
   status.textContent=when?"Programando…":"Enviando…";
   const payload={id:attemptId,context:multi?"general_multi_v1":"general",recipient:to.value,...(multi?extras:{}),subject:subject.value,categories:categoryPicker.value(),...mailPayload,sender:from,in_reply_to:message?.id||null};
   const {data,error}=await sb.functions.invoke(when?"portfolio-crm-scheduled":"portfolio-crm-mail",{body:when?{...payload,action:"schedule",scheduled_at:when}:payload});
   if(!isAdmin||currentUser?.id!==composeActor||!form.isConnected)return;if(error)throw error;
   if(when&&data?.status==="scheduled"){try{await store.remove();}catch{notice("Programación registrada; el borrador se reconciliará al volver a abrir.",true);}dispose();notice("Correo programado.",false,{success:true});mailboxMode="scheduled";mailboxAccount=from;mailboxThreadKey=null;mailboxReturnPage=0;mailboxPage=0;await loadMailbox();return;}
   if(data?.status==="accepted"){try{await store.remove();}catch{notice("Correo aceptado. El borrador se reconciliará al volver a abrirlo.",true);}dispose();notice("Correo aceptado por Resend.",false,{success:true});mailboxMode="sent";mailboxAccount=from;mailboxThreadKey=null;mailboxReturnPage=0;mailboxPage=0;await loadMailbox();return;}
   const labels={invalid_recipients:"Revisá los destinatarios.",multi_recipient_disabled:"CC/CCO no está habilitado; no se omitió ningún destinatario.",schedule_disabled:"La programación aún no está habilitada.",invalid_date:"La fecha no es válida.",invalid:"Revisá los datos del correo.",files_not_configured:"El envío con archivos aún no está habilitado.",invalid_files:"Revisá los archivos adjuntos o imágenes.",invalid_sender:"Seleccioná una cuenta autorizada. Actualizá el CRM si es necesario.",sender_mismatch:"La cuenta no coincide con el correo original.",conflict:"El intento no coincide con el envío registrado; requiere revisión.",invalid_email:"Revisá la dirección del destinatario.",unavailable:"No se pudo autorizar el envío.",recipient_changed:"La dirección cambió; revisá el destinatario.",contact_blocked:"No se pudo autorizar el destinatario. Revisá las condiciones de envío.",decision_changed:"Revisá la decisión de la solicitud.",limit:"Límite de 90 unidades de destinatario de CRM por 24 horas.",duplicate:"Ya se envió un mensaje idéntico recientemente.",uncertain_previous:"No se pudo autorizar el envío. Consultá Enviados antes de repetir.",failed:"El proveedor rechazó el envío.",invalid_reply:"El destinatario no coincide con el mensaje.",sender_not_configured:"Remitente no habilitado."};
   status.textContent=labels[data?.status]||"Resultado no confirmado. Consultá Enviados antes de repetir.";
   if(canReleaseDraftAttempt(data?.status,previousAttempt)){const retainedAttempt=attemptId;attemptId=null;if(await flushDraft(true)){sender.disabled=locked;categoryPicker.setDisabled(false);to.disabled=false;subject.disabled=false;body.disabled=false;format.lock(false);}else{attemptId=retainedAttempt;recoveredAttempt=true;status.textContent="No se guardó la liberación del intento. Reabrí el borrador para reconciliarlo.";}}
  }catch{status.textContent="Resultado no confirmado. Consultá Enviados antes de repetir."; }
  finally{sending=false;recipientControls.setDisabled(Boolean(attemptId)||recoveredAttempt);if(when&&attemptId&&!disposed){recoveredAttempt=true;status.textContent="Programación sin confirmar. No se repetirá automáticamente; consultá Programados o reabrí el borrador.";}submit.disabled=recoveredAttempt;schedule.disabled=recoveredAttempt||Boolean(attemptId);cancel.disabled=false;}
 });
 root.prepend(form);if(message&&locked)format.focus();else (message?sender:to).focus();
}
