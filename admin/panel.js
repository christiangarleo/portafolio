import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.57.0/+esm";
import { attachMailFormat } from "./mail-format-ui.js?v=10";
import { createSignatureStore } from "./mail-signatures.js?v=3";
import { createSignatureManager } from "./mail-signatures-ui.js?v=11";
import { createMailLibrary } from "./mail-library.js?v=3";
import { createDraftStore } from "./mail-drafts.js?v=2";
import { sentText } from "./mail-format.js?v=4";
import { createLeadCRM, CRM_SENDERS, crmSenderChoice } from "./solicitudes.js?v=23-crm-limit90s";
const sb = createClient("https://gprhevdotoykofrxbufv.supabase.co", "sb_publishable_vTBBhrnC-kevNf9AJeZiyw_zGG4AB_I", { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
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
  close.type="button";close.textContent="×";close.setAttribute("aria-label","Cerrar mensaje");
  close.style.cssText="float:right;margin:-6px -7px -6px 10px;padding:3px 8px;font-size:21px;background:transparent;border:0;color:inherit;cursor:pointer;";
  close.addEventListener("click",()=>{clearTimeout(noticeTimer);status.hidden=true;});
  status.append(close);status.dataset.error=String(error);status.hidden=false;
  if(success)noticeTimer=setTimeout(()=>{status.hidden=true;},4000);
}
const bucket="cv-personalizados";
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
const mailLibrary=createMailLibrary({sb,actor:()=>isAdmin?currentUser?.id:null});
const signatureStore=createSignatureStore({richVersion:2,auth:sb.auth,actor:()=>isAdmin?currentUser?.id:null,accounts:CRM_SENDERS});
const signatureManager=createSignatureManager({richVersion:2,assetLibrary:mailLibrary,root:el("mailSignatureSettings"),store:signatureStore,accounts:CRM_SENDERS,confirm:message=>window.CGADialog.confirm(message,{danger:true})});
const settingsToggle=el("mailSettingsToggle"),settingsPanel=el("mailSettingsPanel");function closeMailSettings(){settingsPanel.hidden=true;settingsToggle.setAttribute("aria-expanded","false");}settingsToggle.onclick=()=>{if(!isAdmin)return;settingsPanel.hidden=!settingsPanel.hidden;settingsToggle.setAttribute("aria-expanded",String(!settingsPanel.hidden));};el("mailSettingsClose").onclick=()=>{closeMailSettings();settingsToggle.focus();};document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!settingsPanel.hidden&&!el("cgaSignatureDialog").open){closeMailSettings();settingsToggle.focus();}});
function show(screen){
  el("mailSettingsToggle").hidden=screen!=="app";
  if(screen!=="app"){activeDraftFlush=null;draftDirty=false;el("mailSettingsPanel").hidden=true;el("mailSettingsToggle").setAttribute("aria-expanded","false");el("mailComposerHost").replaceChildren();}
  el("loginPanel").hidden=screen!=="login";
  el("pendingPanel").hidden=screen!=="pending";
  el("app").hidden=screen!=="app";
  el("adminLogoutHeader").hidden=screen!=="app";
  if(screen!=="app"){mailLibrary.clear();signatureStore.reset();signatureManager.reset();el("crmMailbox").replaceChildren();++mailboxGeneration;}
}
async function verifyAdmin(){
  const {data:{user},error}=await sb.auth.getUser();
  if(error||!user){ currentUser=null;isAdmin=false;show("login");return; }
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
  await loadDocuments();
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
  if(signatureManager.isBusy()){notice("Esperá a que termine el guardado de firmas.",true);return;}
  if(activeDraftFlush&&!await activeDraftFlush()){if(!await window.CGADialog.confirm("El borrador no se guardó. ¿Cerrar sesión igualmente?",{danger:true}))return;}
  await sb.auth.signOut();
  currentUser=null;isAdmin=false;
  try{sessionStorage.removeItem("cga-admin-view")}catch{}
  show("login");
  notice("Sesión cerrada correctamente.");
}));

let mailboxMode="received",mailboxAccount="",mailboxPage=0,mailboxGeneration=0;
const adminViews=["overview","leads","mail","cv","portfolio"];
function readAdminView(){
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
    if(button.id==="quickUploadCV"||button.dataset.goUpload==="true")setCVFormOpen(true);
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
  el("statCV").textContent=documentsLoaded?String(documents.length):"—";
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
  if(documentsLoaded&&documents.length===0)suggestion(
    "No hay CV cargados.",
    "Nuevo CV","cv"
  );
  if(portfoliosLoaded&&!publishedPortfolios.has("Christian_Arleo_Portfolio_EN.pdf"))suggestion(
    "Falta el PDF en inglés.",
    "Publicar","portfolio"
  );
  if(!target.children.length){
    const p=node("p",totals.loaded?"No hay tareas urgentes pendientes en el panel.":"Consultando datos de la oficina…");
    target.append(p);
  }
}
function applyDocumentFilter(){
  const query=el("documentsFilter").value.toLocaleLowerCase().trim();
  const cards=[...el("documents").querySelectorAll("article.item")];
  let visible=0;
  for(const card of cards){
    const fits=!query||card.textContent.toLocaleLowerCase().includes(query);
    card.hidden=!fits;
    if(fits)visible++;
  }
  const label=el("documentsCount");
  if(!documentsLoaded)label.textContent="Consultando documentos…";
  else label.textContent=visible===documents.length
    ?documents.length+" CV registrados"
    :"Mostrando "+visible+" de "+documents.length+" CV";
}
el("documentsFilter").addEventListener("input",applyDocumentFilter);

/* Formularios por demanda: nunca se abre una carga sin decisión del titular. */
function setCVFormOpen(open){
  const panel=el("cvUploadForm");
  panel.hidden=!open;
  el("newCVToggle").setAttribute("aria-expanded",String(open));
  if(open){
    el("company").focus();
    panel.scrollIntoView({block:"nearest",behavior:"smooth"});
  }else{
    el("uploadForm").reset();
    el("newCVToggle").focus();
  }
}
el("newCVToggle").addEventListener("click",()=>setCVFormOpen(el("cvUploadForm").hidden));
el("cancelCVUpload").addEventListener("click",()=>setCVFormOpen(false));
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
async function loadDocuments(){
 const {data,error}=await sb.from("portfolio_cv_documents").select("*").order("created_at",{ascending:false}).limit(200);
 const target=el("documents");target.replaceChildren();
 if(error){target.textContent=error.message;return;}
 documents=data||[];
 documentsLoaded=true;
 refreshOverview();
 if(!documents.length){
   target.textContent="";
   const empty=node("div",undefined,"adminEmptyState");
   const title=node("h3","Tu biblioteca está vacía");
   const subtitle=node("p","Agregá el primer CV personalizado.");
   const button=node("button","Nuevo CV");
   button.type="button";button.dataset.cgaIcon="plus";
   button.addEventListener("click",()=>setCVFormOpen(true));
   empty.append(title,subtitle,button);target.append(empty);
   window.CGAIcons?.decorate(empty);
   applyDocumentFilter();return;
 }
 for(const x of documents){
   const box=node("article",undefined,"item");const title=node("strong",x.company_name+" · "+x.ruc+" · "+x.role_name);
   const tags=node("div");
   for(const label of [x.is_active?"Activo":"Desactivado",x.is_main?"Principal":"Alternativo",x.expires_at? (new Date(x.expires_at)>new Date()?"Vence "+new Date(x.expires_at).toLocaleString("es-PE"):"Vencido"):"Sin vencimiento"]){
     tags.append(node("span",label,"pill"));
   }
   box.append(title,tags,node("small",x.original_filename+" · Subido "+new Date(x.created_at).toLocaleString("es-PE")));
   const stateRow=node("div",undefined,"itemStatus");
   const stateLabel=node("label","Estado interno: ");
   stateLabel.htmlFor="state-"+x.id;
   const stateSelect=node("select");
   stateSelect.id="state-"+x.id;
   stateSelect.dataset.statusId=x.id;
   const statuses=[["preparado","Preparado"],["postulado","Postulado"],["en_proceso","En proceso"],["finalizado","Finalizado"]];
   for(const [value,label] of statuses) {
     const option=node("option",label);option.value=value;
     stateSelect.append(option);
   }
   stateSelect.value=x.application_status||"preparado";
   stateRow.append(stateLabel,stateSelect);
   box.append(stateRow);
   const actions=node("div",undefined,"itemActions");
   const portal=node("a","Abrir portal de la empresa ↗");
   portal.href="/empresa/?ruc="+encodeURIComponent(x.ruc);
   portal.target="_blank";
   portal.rel="noopener noreferrer";
   portal.dataset.cgaIcon="external";
   actions.append(portal);
   const availableActions=[["download","Ver PDF"],["edit","Editar"],["toggle",x.is_active?"Desactivar":"Activar"],["delete","Eliminar"]];
   if(!x.is_main) availableActions.splice(2,0,["main","Marcar principal"]);
   for(const [action,label] of availableActions){
     const b=node("button",label);b.type="button";b.dataset.id=x.id;b.dataset.action=action;
     b.dataset.cgaIcon={download:"eye",edit:"edit",main:"check",toggle:x.is_active?"close":"check",delete:"trash"}[action];
     if(action==="delete")b.title="Eliminar definitivamente este CV";
     actions.append(b);
   }
   box.append(actions);target.append(box);
 }
 applyDocumentFilter();
}
el("reloadDocuments").addEventListener("click",loadDocuments);
el("documents").addEventListener("change", async e => {
  const control=e.target.closest("select[data-status-id]");
  if(!control || !isAdmin) return;
  const id=control.dataset.statusId;
  const selected=control.value;
  if(!["preparado","postulado","en_proceso","finalizado"].includes(selected))return;
  control.disabled=true;control.setAttribute("aria-busy","true");
  const {error}=await sb.from("portfolio_cv_documents").update({application_status:selected}).eq("id",id);
  if(error) {
    notice("No se pudo actualizar el estado: "+error.message,true);
    await loadDocuments();
  } else {
    notice("Estado de postulación actualizado (visible solo en administración).");
    await loadDocuments();
  }
});
el("uploadForm").addEventListener("submit",async e=>{
  e.preventDefault();if(!isAdmin){notice("Sin autorización",true);return;}
  const file=el("pdf").files[0],ruc=el("ruc").value.trim().replace(/\s+/g," ").toUpperCase();
  if(!file||!/^[\p{L}\p{N}][\p{L}\p{N} ._/#&()-]{0,63}$/u.test(ruc)||!file.name.toLowerCase().endsWith(".pdf")||file.size>30*1024*1024){notice("Revisá el identificador de empresa y el PDF (máximo 30 MB).",true);return;}
  const main=el("principal").checked;const expiry=el("expires").value;
  const path="companies/"+crypto.randomUUID()+".pdf";const btn=el("uploadButton");btn.disabled=true;
  notice("Subiendo archivo privado…");
  try {
    const upload=await sb.storage.from(bucket).upload(path,file,{cacheControl:"0",upsert:false,contentType:"application/pdf"});
    if(upload.error)throw upload.error;
    if(main){
      const {error:offError}=await sb.from("portfolio_cv_documents").update({is_main:false}).eq("ruc",ruc).eq("is_main",true);
      if(offError)throw offError;
    }
    const added=await sb.from("portfolio_cv_documents").insert({
       company_name:el("company").value.trim(),ruc,role_name:el("position").value.trim(),
       original_filename:file.name,storage_path:path,is_active:true,is_main:main,
       application_status:el("applicationStatus").value,
       expires_at:expiry?new Date(expiry).toISOString():null
    });
    if(added.error){await sb.storage.from(bucket).remove([path]);throw added.error;}
    e.target.reset();el("principal").checked=true;el("applicationStatus").value="preparado";
    notice("CV guardado y disponible para esta empresa.");
    setCVFormOpen(false);
    await loadDocuments();
  } catch(err){notice("No se pudo subir: "+err.message,true);}
  finally{btn.disabled=false;}
});
el("documents").addEventListener("click",async e=>{
  const btn=e.target.closest("button[data-id]");if(!btn)return;
  const x=documents.find(v=>v.id===btn.dataset.id);if(!x)return;
  const action=btn.dataset.action;btn.disabled=true;
  try{
    if(action==="download"){
      const {data,error}=await sb.storage.from(bucket).createSignedUrl(x.storage_path,60,{download:x.original_filename});
      if(error)throw error;window.open(data.signedUrl,"_blank","noopener");
    }else if(action==="edit"){
      const newName=await window.CGADialog.edit("Nombre de la vacante o puesto",x.role_name);
      if(newName===null)return;
      const value=newName.trim();
      if(!value || value.length>180){notice("Ingresá una vacante de 1 a 180 caracteres.",true);return;}
      const {error}=await sb.from("portfolio_cv_documents").update({role_name:value}).eq("id",x.id);
      if(error)throw error;
      notice("Vacante actualizada.");await loadDocuments();
    }else if(action==="main"){
      const a=await sb.from("portfolio_cv_documents").update({is_main:false}).eq("ruc",x.ruc).eq("is_main",true);
      if(a.error)throw a.error;
      const b=await sb.from("portfolio_cv_documents").update({is_main:true}).eq("id",x.id);
      if(b.error)throw b.error;
      notice("CV principal actualizado.");await loadDocuments();
    }else if(action==="toggle"){
      const a=await sb.from("portfolio_cv_documents").update({is_active:!x.is_active}).eq("id",x.id);
      if(a.error)throw a.error;notice(x.is_active?"CV desactivado.":"CV activado.");await loadDocuments();
    }else if(action==="delete"){
      if(!await window.CGADialog.confirm("¿Eliminar definitivamente este CV y su archivo?",{danger:true}))return;
      const a=await sb.storage.from(bucket).remove([x.storage_path]);if(a.error)throw a.error;
      const b=await sb.from("portfolio_cv_documents").delete().eq("id",x.id);if(b.error)throw b.error;
      notice("CV eliminado.");await loadDocuments();
    }
  }catch(err){notice(err.message,true);}finally{btn.disabled=false;}
});
const leadCRM=createLeadCRM({sb,el,node,notice,getDocuments:()=>documents,loadDocuments,bucket});
async function loadLeads(){await leadCRM.load();refreshOverview();}
el("reloadLeads").addEventListener("click",loadLeads);
verifyAdmin().catch(e=>notice(e.message,true));
// Private general mailbox. No raw HTML rendering and no external resources.
async function loadMailbox(){
 if(!isAdmin)return;
 const generation=++mailboxGeneration,root=el("crmMailbox");
 const controls=node("div",undefined,"crmFilters"),list=node("div"),status=node("p","Consultando…");
 for(const [key,label] of [["received","Recibidos"],["unread","No leídos"],["unassigned","Sin solicitud"],["sent","Enviados"]]){
  const b=node("button",label);b.type="button";b.setAttribute("aria-pressed",String(mailboxMode===key));b.onclick=()=>{mailboxMode=key;mailboxPage=0;void loadMailbox()};controls.append(b);
 }
 const account=node("select");account.setAttribute("aria-label","Filtrar por cuenta corporativa");
 for(const [value,label] of [["","Todas las cuentas"],...CRM_SENDERS.map(a=>[a,a])]){const option=node("option",label);option.value=value;account.append(option);}
 account.value=mailboxAccount;account.onchange=()=>{mailboxAccount=account.value;mailboxPage=0;void loadMailbox();};controls.append(account);
 const compose=node("button","Redactar");compose.type="button";compose.onclick=()=>void openMailboxComposer(root);controls.append(compose);const drafts=node("button","Borradores");drafts.type="button";drafts.onclick=()=>void openMailboxComposer(root);controls.append(drafts);
 const refresh=node("button","Actualizar");refresh.type="button";refresh.onclick=()=>void loadMailbox();controls.append(refresh);root.replaceChildren(controls,status,list);
 const sent=mailboxMode==="sent",from=mailboxPage*30;
 let query=sent?sb.from("portfolio_crm_mail").select("id,subject,body,recipient,sender,status,created_at",{count:"exact"}):sb.from("portfolio_crm_inbound").select("id,lead_id,sender,recipients,subject,body,body_limited,attachment_count,received_at,read_at",{count:"exact"});
 if(mailboxAccount)query=sent?query.eq("sender",mailboxAccount):query.contains("recipients",[mailboxAccount]);
 if(mailboxMode==="unread")query=query.is("read_at",null);
 if(mailboxMode==="unassigned")query=query.is("lead_id",null);
 const {data,error,count}=await query.order(sent?"created_at":"received_at",{ascending:false}).order("id",{ascending:false}).range(from,from+29);
 if(generation!==mailboxGeneration||!isAdmin)return;
 if(error){status.textContent="No se pudo consultar el correo.";return;}
 status.textContent=(count??0)+" mensajes";
 const handoffs=new Map();let handoffLookupFailed=false;
 const handoffIds=!sent?(data||[]).filter(m=>m.attachment_count>0).map(m=>m.id):[];
 if(handoffIds.length){
  const result=await sb.from("cga_mail_gmail_handoffs").select("inbound_id,status").in("inbound_id",handoffIds);
  if(generation!==mailboxGeneration||!isAdmin)return;
  handoffLookupFailed=Boolean(result.error);if(!result.error)for(const h of result.data||[])handoffs.set(h.inbound_id,h.status);
 }
 for(const m of data||[]){
  const card=node("article",undefined,"crmMailItem crmConversationItem");card.dataset.direction=sent?"out":"in";card.dataset.unread=String(!sent&&!m.read_at);
  card.append(node("strong",m.subject||"Sin asunto"),node("p",(sent?"De: "+m.sender+" · Para: "+m.recipient:"De: "+m.sender+" · Para: "+(m.recipients||[]).join(", "))),node("small",new Date(sent?m.created_at:m.received_at).toLocaleString("es-PE")+" · "+(sent?m.status:m.read_at?"Leído":"Nuevo")));
  const content=node("details");content.append(node("summary","Ver mensaje"),node("p",sent?sentText(m.body):m.body,"crmMailBody"));card.append(content);
  if(!sent){
   const respond=node("button","Responder");respond.type="button";respond.onclick=()=>openMailboxComposer(root,m);card.append(respond);
   card.append(node("small",m.lead_id?"Solicitud asociada por ruta o correo coincidente. Identidad no verificada.":"Sin solicitud asociada. Identidad no verificada."));
   if(m.body_limited)card.append(node("p","Contenido parcial. Revisar el original en Resend."));
   if(m.attachment_count){
    const handoff=handoffs.get(m.id);
    if(handoff==="accepted"&&/^[a-f0-9-]{36}$/.test(m.id)){
     const gmail=node("a","Abrir adjuntos en Gmail");gmail.href="https://mail.google.com/mail/#search/"+encodeURIComponent('in:inbox subject:"CGA-ADJUNTOS-'+m.id+'" from:hola@christianarleo.com');gmail.target="_blank";gmail.rel="noopener noreferrer";
     card.append(gmail,node("small","Reenvío aceptado; confirmar recepción y avisos de Gmail antes de abrir. Usá la cuenta Gmail configurada."));
    }else if(handoff==="claimed"||handoff==="send_uncertain"){
     card.append(node("small","Reenvío a Gmail no confirmado. Buscá el mensaje en Gmail antes de realizar cualquier nuevo envío; no se reintentará automáticamente."));
    }else{
     const reasons={excluded:"No elegible para el reenvío selectivo.",blocked_limits:"Cantidad o tamaño de adjuntos excedido.",blocked_route:"Ruta de recepción no autorizada.",blocked_metadata:"Formato o metadatos no admitidos.",blocked_content:"Contenido no válido.",blocked_known_infected:"Archivo bloqueado por detección previa.",quota_deferred:"Cupo de reenvíos agotado.",failed_preflight:"No se pudo preparar el reenvío."};
     const why=handoffLookupFailed?"No se pudo consultar el estado del reenvío.":reasons[handoff]||"Sin reenvío registrado (mensaje anterior o función no activa).";
     card.append(node("small",why+" La cuarentena sigue vigente."));
     if(handoff&&handoff!=="blocked_known_infected")card.append(node("small","Si necesitás el documento, pedile al remitente conocido un nuevo envío compatible. No descargues archivos sin verificar."));
    }
    const attachments=node("div"),load=node("button","Ver adjuntos ("+m.attachment_count+")");load.type="button";attachments.append(load);card.append(attachments);
    load.onclick=async()=>{
     const actor=currentUser?.id,active=()=>isAdmin&&currentUser?.id===actor&&generation===mailboxGeneration&&attachments.isConnected;
     load.disabled=true;
     try{
      const result=await sb.from("portfolio_crm_inbound_attachments").select("file_id").eq("inbound_id",m.id).order("created_at",{ascending:true}).limit(8);
      if(!active())return;
      if(result.error)throw Error("No se pudieron consultar los adjuntos.");
      const rows=await Promise.all((result.data||[]).map(x=>mailLibrary.get(x.file_id)));
      if(!active())return;
      attachments.replaceChildren(load);
      if(rows.length<m.attachment_count)attachments.append(node("p","Hay adjuntos aún no disponibles en CGA. Revisar el original en Resend."));
      for(const row of rows){
       const item=node("div"),label=node("span",row.name+" · "+Math.ceil(row.size/1024)+" KB · "+({pending:"En cuarentena",infected:"Bloqueado",error:"Error de análisis",clean:"Disponible"}[row.scan_status]||"Sin verificar"));item.append(label);
       if(row.scan_status==="clean"){
        const b=node("button","Descargar");b.type="button";b.onclick=async()=>{b.disabled=true;try{const file=await mailLibrary.download(row.id);if(!active())return;const url=URL.createObjectURL(file.blob);try{const a=document.createElement("a");a.href=url;a.download=file.name;document.body.append(a);try{a.click();}finally{a.remove();}}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}catch{if(active())notice("No se pudo descargar el archivo verificado.",true);}finally{if(active())b.disabled=false;}};item.append(b);
       }
       attachments.append(item);
      }
      load.textContent="Actualizar adjuntos";
     }catch{if(active()){attachments.replaceChildren(load,node("p","Adjuntos no disponibles. Revisar el original en Resend."));}}finally{if(active())load.disabled=false;}
    };
   }
   if(!m.read_at){const read=node("button","Marcar como leído");read.type="button";read.onclick=async()=>{read.disabled=true;const r=await sb.from("portfolio_crm_inbound").update({read_at:new Date().toISOString()}).eq("id",m.id).is("read_at",null).select("id").maybeSingle();if(r.error){notice("No se pudo marcar como leído.",true);read.disabled=false;}else void loadMailbox();};card.append(read);}
  }
  list.append(card);
 }
 if(!data?.length)list.append(node("p","No hay mensajes en esta bandeja."));
 const pag=node("div",undefined,"crmFilters");
 for(const [label,delta,disabled] of [["Anterior",-1,mailboxPage===0],["Siguiente",1,from+30>=(count??0)]]){const b=node("button",label);b.type="button";b.disabled=disabled;b.onclick=()=>{mailboxPage+=delta;void loadMailbox()};pag.append(b);}
 root.append(pag);
}

async function openMailboxComposer(root,message=null){
 root=el("mailComposerHost");
 if(!isAdmin)return;
 if(root.querySelector(".crmGeneralComposer")){const existing=root.querySelector(".crmGeneralComposer");existing.dataset.minimized="false";existing.querySelector(".cgaComposerMin").setAttribute("aria-expanded","true");existing.querySelector("input:not(:disabled),select:not(:disabled)")?.focus();return;}
 if(draftOpening)return;draftOpening=true;const composeActor=currentUser?.id;
 let store,saved=null;try{
  store=createDraftStore({sb,actor:()=>isAdmin?currentUser?.id:null,accounts:CRM_SENDERS});saved=await store.load();
  if(!isAdmin||currentUser?.id!==composeActor)return;
  if(saved?.attempt){
   const prior=await sb.from("portfolio_crm_mail").select("status").eq("id",saved.attempt).eq("actor_id",composeActor).maybeSingle();
   if(!isAdmin||currentUser?.id!==composeActor)return;
   if(!prior.error&&prior.data?.status==="accepted"){await store.remove();saved=null;notice("El envío anterior fue aceptado; se liberó su borrador.");}
   else if(!prior.error&&prior.data?.status==="failed"){saved={...saved,attempt:null};await store.save(saved);}
  }
  if(saved){if(saved.reply){const r=await sb.from("portfolio_crm_inbound").select("id,sender,recipients,subject").eq("id",saved.reply).maybeSingle();if(r.error||!r.data)throw Error("No se encontró el mensaje original del borrador.");message=r.data;}else message=null;}
 }catch(error){if(isAdmin&&currentUser?.id===composeActor)notice(error.message||"No se pudo recuperar el borrador.",true);return;}finally{draftOpening=false;}
 if(!isAdmin||currentUser?.id!==composeActor||root.querySelector(".crmGeneralComposer"))return;
 const form=node("form",undefined,"crmReplyEditor crmGeneralComposer cgaFloatingComposer"),heading=node("h3",message?"Responder":"Nuevo correo");form.dataset.minimized="false";form.dataset.maximized="false";const header=node("div",undefined,"cgaComposerHeader");const tools=node("div",undefined,"cgaComposerTools");function tool(label,icon,cls){const b=node("button",icon,cls);b.type="button";b.title=label;b.setAttribute("aria-label",label);return b;}const min=tool("Minimizar o restaurar","−","cgaComposerMin"),max=tool("Maximizar o restaurar","⤢","cgaComposerMax"),close=tool("Cerrar compositor","×","cgaComposerClose");min.setAttribute("aria-expanded","true");max.setAttribute("aria-pressed","false");tools.append(min,max,close);header.append(heading,tools);min.onclick=()=>{const v=form.dataset.minimized!=="true";form.dataset.minimized=String(v);min.setAttribute("aria-expanded",String(!v));};max.onclick=()=>{const v=form.dataset.maximized!=="true";form.dataset.maximized=String(v);form.dataset.minimized="false";min.setAttribute("aria-expanded","true");max.setAttribute("aria-pressed",String(v));};
 const {select:sender,locked}=crmSenderChoice(node,message);
 const to=node("input"),subject=node("input"),body=node("textarea");
 to.type="email";to.required=true;to.maxLength=254;to.value=message?.sender||"";to.readOnly=Boolean(message);
 subject.required=true;subject.maxLength=180;subject.value=message?(/^re:/i.test(message.subject)?message.subject:"Re: "+message.subject).slice(0,180):"";
 body.required=true;body.maxLength=5000;body.rows=8;
 function field(label,control){const wrap=node("div",undefined,"crmField"),lab=node("label",label);control.id="mail-"+crypto.randomUUID();lab.htmlFor=control.id;wrap.append(lab,control);return wrap;}
 const submit=node("button","Enviar","cgaComposerSend");submit.type="submit";
 const cancel=tool("Descartar correo","×","cgaComposerDiscard");close.onclick=()=>{form.dataset.minimized="true";min.setAttribute("aria-expanded","false");void flushDraft();};
 const status=node("p",message&&!locked?"Seleccioná la identidad desde la cual querés responder.":"");status.setAttribute("role","status");
 const format=attachMailFormat(body,{richVersion:2,assetLibrary:mailLibrary,signatureProvider:()=>signatureStore.snapshot(),sender,manageSignatures:done=>signatureManager.open(done)});
 const composerBody=node("div",undefined,"cgaComposerBody"),footer=node("div",undefined,"cgaComposerFooter");const shareLink=node("a","Crear enlace de descarga (PDF propio)");shareLink.href="/admin/share/";shareLink.target="_blank";shareLink.rel="noopener noreferrer";shareLink.title="Abrir el generador de enlaces sin cerrar este borrador";composerBody.append(field("De",sender),field("Para",to),field("Asunto",subject),shareLink,format.element,body);footer.append(submit,cancel,status);form.append(header,composerBody,footer);
 let attemptId=saved?.attempt||null,recoveredAttempt=Boolean(attemptId),sending=false,disposed=false,queue=Promise.resolve(),lastState="",saveError=false;
 const draftStatus=node("small","","cgaDraftStatus");header.insertBefore(draftStatus,tools);
 if(saved){if(!locked)sender.value=saved.sender;sender.dispatchEvent(new Event("change"));if(!message)to.value=saved.to;subject.value=saved.subject;if(!format.restoreDraft(saved))status.textContent="La firma anterior ya no está disponible; revisala antes de enviar.";}
 function snapshot(){return {v:1,sender:sender.value,to:to.value,subject:subject.value,...format.draftState(),reply:message?.id||null,attempt:attemptId};}
 try{lastState=JSON.stringify(snapshot());}catch{draftDirty=true;}
 // Serialize saves and never reuse a stale CAS version from another tab.
 function flushDraft(force=false){const task=async()=>{if(disposed||!form.isConnected||!isAdmin||currentUser?.id!==composeActor)return false;if(sending&&!force)return true;try{const value=snapshot(),key=JSON.stringify(value);if(key!==lastState||force||saveError){await store.save(value);lastState=key;saveError=false;}draftDirty=JSON.stringify(snapshot())!==lastState;draftStatus.textContent=draftDirty?"Cambios pendientes":"Borrador guardado";return true;}catch(e){draftDirty=true;saveError=true;draftStatus.textContent="No guardado";status.textContent=e.message||"No se pudo guardar el borrador.";return false;}};const pending=queue.then(task,task);queue=pending.catch(()=>false);return pending;}
 function dispose(){disposed=true;observer.disconnect();clearInterval(timer);if(activeDraftFlush===flushDraft)activeDraftFlush=null;draftDirty=false;form.remove();}
 let autosaving=false;const timer=setInterval(async()=>{if(!form.isConnected){observer.disconnect();clearInterval(timer);return;}if(!sending&&!autosaving){autosaving=true;try{await flushDraft();}finally{autosaving=false;}}},800);activeDraftFlush=flushDraft;
 const changed=()=>{draftDirty=true;draftStatus.textContent="Guardando…";};form.addEventListener("input",changed);const observer=new MutationObserver(changed);observer.observe(format.editor,{childList:true,characterData:true,attributes:true,subtree:true});form.addEventListener("change",()=>{draftDirty=true;});
 cancel.onclick=async()=>{if(sending||attemptId){status.textContent="Consultá Enviados antes de descartar un intento no confirmado.";return;}if(!await window.CGADialog.confirm("¿Descartar este borrador?",{danger:true}))return;sending=true;try{await queue;await store.remove();dispose();}catch(e){status.textContent=e.message;sending=false;}};
 if(recoveredAttempt){format.lock(true);sender.disabled=to.disabled=subject.disabled=submit.disabled=true;status.textContent="Envío anterior no confirmado. No se reintentará automáticamente.";const reconcile=tool("Consultar estado","Consultar estado","cgaDraftReconcile");footer.insertBefore(reconcile,status);reconcile.onclick=async()=>{reconcile.disabled=true;try{const r=await sb.from("portfolio_crm_mail").select("status").eq("id",attemptId).eq("actor_id",composeActor).maybeSingle();if(!isAdmin||currentUser?.id!==composeActor||!form.isConnected)return;if(r.error)throw Error("No se pudo comprobar el estado.");if(r.data?.status==="accepted"){await queue;await store.remove();dispose();notice("Envío anterior aceptado; borrador liberado.");}else if(r.data?.status==="failed"){attemptId=null;if(!await flushDraft(true))throw Error("No se pudo guardar la reconciliación.");recoveredAttempt=false;reconcile.remove();sender.disabled=locked;to.disabled=subject.disabled=submit.disabled=false;format.lock(false);status.textContent="Envío anterior fallido. Podés editar y enviar de nuevo.";}else status.textContent="Aún no hay resultado definitivo. No se reenviará.";}catch(e){status.textContent=e.message;}finally{reconcile.disabled=false;}};}
 form.addEventListener("submit",async e=>{
  e.preventDefault();if(submit.disabled||sending||recoveredAttempt||!isAdmin||!CRM_SENDERS.includes(sender.value))return;if(format.isFileBusy()){status.textContent="Terminá la carga del archivo antes de enviar.";return;}submit.disabled=true;sending=true;
  const from=sender.value;format.lock(true);sender.disabled=true;cancel.disabled=true;to.disabled=true;subject.disabled=true;body.disabled=true;
  let mailPayload;try{mailPayload=await format.filesPayload();}catch(error){status.textContent=error.message||"Revisá el mensaje y sus archivos.";if(!attemptId){format.lock(false);sender.disabled=locked;cancel.disabled=false;to.disabled=false;subject.disabled=false;body.disabled=false;}submit.disabled=false;sending=false;return;}
  if(!isAdmin||currentUser?.id!==composeActor||!form.isConnected)return;
  try{
   if(!await window.CGADialog.confirm("¿Enviar este correo a "+to.value+" desde "+from+"?")){if(!attemptId){sender.disabled=locked;to.disabled=false;subject.disabled=false;body.disabled=false;format.lock(false);}return;}
   if(!isAdmin||currentUser?.id!==composeActor||!form.isConnected)return;
   const previousAttempt=attemptId;attemptId=attemptId||crypto.randomUUID();if(!await flushDraft(true)){attemptId=previousAttempt;if(!attemptId){sender.disabled=locked;to.disabled=false;subject.disabled=false;body.disabled=false;format.lock(false);}return;}if(!isAdmin||currentUser?.id!==composeActor||!form.isConnected)return;cancel.disabled=true;to.disabled=true;subject.disabled=true;body.disabled=true;
   status.textContent="Enviando…";
   const {data,error}=await sb.functions.invoke("portfolio-crm-mail",{body:{id:attemptId,context:"general",recipient:to.value,subject:subject.value,...mailPayload,sender:from,in_reply_to:message?.id||null}});
   if(!isAdmin||currentUser?.id!==composeActor||!form.isConnected)return;if(error)throw error;
   if(data?.status==="accepted"){try{await store.remove();}catch{notice("Correo aceptado. El borrador se reconciliará al volver a abrirlo.",true);}dispose();notice("Correo aceptado por Resend.",false,{success:true});mailboxMode="sent";mailboxAccount=from;mailboxPage=0;await loadMailbox();return;}
   const labels={files_not_configured:"El envío con archivos aún no está habilitado.",invalid_files:"Revisá los archivos adjuntos o imágenes.",invalid_sender:"Seleccioná una cuenta autorizada. Actualizá el CRM si es necesario.",sender_mismatch:"La cuenta no coincide con el correo original.",conflict:"El intento no coincide con el envío registrado.",contact_blocked:"Contacto no autorizado.",decision_changed:"Revisá la decisión de la solicitud.",limit:"Límite de 90 intentos de CRM por 24 horas.",duplicate:"Ya se envió un mensaje idéntico recientemente.",uncertain_previous:"Existe un envío sin confirmar. Consultá Enviados.",failed:"El proveedor rechazó el envío.",invalid_reply:"El destinatario no coincide con el mensaje.",sender_not_configured:"Remitente no habilitado."};
   status.textContent=labels[data?.status]||"Resultado no confirmado. Consultá Enviados antes de repetir.";
   if(["files_not_configured","invalid_files","contact_blocked","decision_changed","limit","duplicate","failed","invalid_reply","sender_not_configured","invalid_sender","sender_mismatch"].includes(data?.status)){attemptId=null;sender.disabled=locked;to.disabled=false;subject.disabled=false;body.disabled=false;format.lock(false);await flushDraft(true);}
  }catch{status.textContent="Resultado no confirmado. Consultá Enviados antes de repetir."; }
  finally{sending=false;submit.disabled=recoveredAttempt;cancel.disabled=false;}
 });
 root.prepend(form);if(message&&locked)format.focus();else (message?sender:to).focus();
}
