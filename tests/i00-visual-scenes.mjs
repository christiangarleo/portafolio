
/* I00-A: real UI modules with synthetic data, no external API, storage or credentials. */
import {createLeadCRM} from "/admin/solicitudes.js";
import {attachMailFormat} from "/admin/mail-format-ui.js";
import {createSignatureManager} from "/admin/mail-signatures-ui.js";
const query=new URLSearchParams(location.search),theme=query.get("theme"),scene=query.get("capture");
document.documentElement.dataset.theme=theme;document.documentElement.style.colorScheme=theme;
const el=id=>document.getElementById(id),status=el("status");let noticeTimer;
function node(tag,text,cls){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;}
/*__REAL_NOTICE__*/
const checks=[],check=(name,condition)=>{if(!condition)throw Error(name);checks.push(name);},pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn){for(let i=0;i<100;i++){if(fn())return;await pause(30);}throw Error("scene timeout: "+scene);}
const frames=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
const button=(root,text)=>[...root.querySelectorAll("button")].find(b=>b.textContent.trim()===text),byLabel=(root,label)=>[...root.querySelectorAll("button")].find(b=>b.getAttribute("aria-label")===label);
function localAction(b,name){return b?.querySelectorAll(":scope > svg.cgaIcon").length===1&&b.querySelector("svg").getAttribute("aria-hidden")==="true"&&b.querySelector("svg").getAttribute("focusable")==="false"&&b.querySelector("use")?.getAttribute("href")==="/theme/icons.svg?v=20261208-i00#"+name&&Boolean(b.getAttribute("aria-label"));}
function geometry(e,label){const r=e.getBoundingClientRect(),w=document.documentElement.clientWidth,h=document.documentElement.clientHeight;const ok=r.width>0&&r.height>0&&r.left>=-1&&r.top>=-1&&r.right<=w+1&&r.bottom<=h+1;check(label+" bounds "+JSON.stringify({x:r.x,y:r.y,width:r.width,height:r.height,w,h}),ok);}
const leadRows=[0,1,2].map(i=>({id:"91000000-0000-4000-8000-"+String(i+1).padStart(12,"0"),company_name:["Estudio Norte","Taller Central","Proyecto Sur"][i],contact_name:"Contacto sintético",email:"fixture@example.invalid",position_or_project:["Coordinación de marketing","Comunicación estratégica","Proyecto audiovisual"][i],kind:i===2?"proyecto":"in_house",decision_status:"pendiente",status:"nuevo",created_at:"2026-12-0"+(i+1)+"T10:00:00Z",language:"es",intake_version:2,intake_data:{position:"Coordinación",work_mode:"hibrido"},observations:"Datos ficticios de control visual."}));
const accounts=["hola@christianarleo.com","correo@christianarleo.com"];
const pdfId="92000000-0000-4000-8000-000000000001",imgId="92000000-0000-4000-8000-000000000002",png=document.createElement("canvas");png.width=320;png.height=180;const ctx=png.getContext("2d");ctx.fillStyle="#61758b";ctx.fillRect(0,0,320,180);ctx.fillStyle="#fff";ctx.font="24px sans-serif";ctx.fillText("Imagen sintética",40,90);const imageURL=png.toDataURL("image/png");
const base={library_archived:false,library_expires_at:null,scan_status:"clean",size:1024},pdf={...base,id:pdfId,name:"propuesta.pdf",library_title:"Propuesta sintética",library_kind:"general",mime:"application/pdf",sha:"a".repeat(64),scan_sha:"a".repeat(64)},image={...base,id:imgId,name:"imagen.png",library_title:"Imagen de prueba",mime:"image/png",sha:"b".repeat(64),scan_sha:"b".repeat(64)};
const preferences=new Map([[imgId,{favorite:true,tags:["Marketing"],last_used_at:null}],[pdfId,{favorite:false,tags:["Propuestas"],last_used_at:null}]]);
const assetLibrary={listAttachments:async()=>[pdf],selectAttachment:async()=>pdf,list:async()=>[image],listShareable:async()=>[pdf],listFilePreferences:async()=>new Map(preferences),listShares:async()=>({items:[{file_id:pdfId,access:"public",slug:"qa-publico",expires:null,downloadLimit:null}]}),get:async id=>id===pdfId?pdf:image,preview:async()=>imageURL,sharePDF:async()=>{throw Error("No real issuance");},setTags:async()=>{throw Error("Read-only capture");},setFavorite:async()=>{throw Error("Read-only capture");}};
try{
 check("UTF-8 fixture",document.characterSet==="UTF-8");
 check("exact viewport",innerWidth===Number(query.get("width")));
 if(scene==="leads-list"||scene==="leads-detail"){
  const shell=el("leadCRM");shell.hidden=false;
  const sb={from(table){const data=table==="portfolio_cv_leads"?leadRows:[];const q={select:()=>q,order:()=>q,in:()=>q,eq:()=>q,is:()=>q,limit:async()=>({data,error:null}),range:async()=>({data,error:null})};return q;},rpc:()=>{throw Error("No mutations");}};
  const crm=createLeadCRM({sb,el,node,notice,getDocuments:()=>[],loadDocuments:async()=>{},cvLibrary:null});await crm.load();window.CGAIcons?.decorate(shell);
  const items=[...shell.querySelectorAll(".crmQueueItem")];check("real lead list",items.length===3&&items.every(x=>x.getAttribute("aria-label")));check("canonical local SVG",Boolean(shell.querySelector('svg.cgaIcon use[href="/theme/icons.svg#refresh"]')));
  if(scene==="leads-detail"){items[1].click();await frames();check("detail selected and focus",el("crmDetailTitle")===document.activeElement&&el("crmActiveDetail").textContent.includes(leadRows[1].company_name));check("detail accessible actions",Boolean(el("crmActiveDetail").querySelector('[data-cga-icon="check"] svg.cgaIcon')));}
  else check("list visible",items[0].getBoundingClientRect().width>0);
  // Selection recreates the workspace; measure the current DOM, not the detached initial rows.
  const liveList=shell.querySelector(".crmInboxList"),liveItems=[...liveList.querySelectorAll(".crmQueueItem")];
  check("current lead list connected",liveList.isConnected&&liveItems.length===3&&liveItems.every(x=>x.isConnected));
  const quiet={listBorder:getComputedStyle(liveList).borderTopWidth,rowShadows:liveItems.map(x=>getComputedStyle(x).boxShadow)};
  if(quiet.listBorder!=="0px"||quiet.rowShadows.some(x=>x!=="none"))throw Error("lead list uses quiet surface: "+JSON.stringify(quiet));
  check("lead list uses quiet surface",true);
  check("lead selection preserves semantic state",shell.querySelectorAll(".crmQueueItem[aria-pressed=true]").length===1);
 }else if(scene==="signature"){
  const host=el("visualScene");host.hidden=false;const signatureRoot=node("div");host.append(signatureRoot);
  const item={id:"93000000-0000-4000-8000-000000000001",name:"Firma profesional",account:accounts[0],body:"Nombre profesional\nComunicación y marketing\nSitio de prueba"};
  const data={items:[item],defaults:{[accounts[0]]:item.id}},store={refresh:async()=>data,isBusy:()=>false,save:async()=>{throw Error("No mutations");}};
  const manager=createSignatureManager({root:signatureRoot,store,accounts,confirm:async()=>false,richVersion:2,assetLibrary});await manager.open();await frames();
  const dialog=el("cgaSignatureDialog");check("actual signature manager",dialog.open&&el("cgaSignatureName").value===item.name&&dialog.getAttribute("aria-labelledby")==="cgaSignatureTitle");geometry(dialog,"signature");check("signature focus",document.activeElement===byLabel(dialog,"Cerrar firmas"));check("signature no horizontal overflow",dialog.scrollWidth<=dialog.clientWidth+1);check("signature close quiet",getComputedStyle(byLabel(dialog,"Cerrar firmas")).borderTopWidth==="0px");check("signature close local SVG",localAction(byLabel(dialog,"Cerrar firmas"),"close"));
 }else if(["attachments","gallery","links"].includes(scene)){
  const host=el("visualScene");host.hidden=false;const source=node("textarea");source.value="Mensaje sintético. No se enviará ningún correo.";host.append(source);const fmt=attachMailFormat(source,{richVersion:2,assetLibrary,shareDownloads:"cloudflare"});host.append(fmt.element);await frames();
  const label={attachments:"Adjuntar archivos",gallery:"Insertar imagen",links:"Enlace"}[scene];byLabel(host,label).click();const d=host.querySelector('dialog[aria-label="'+label+'"]');await until(()=>d?.open&&(scene==="attachments"?d.textContent.includes("Propuesta sintética"):scene==="gallery"?d.querySelector(".cgaPickerGallery")?.dataset.state==="ready":d.textContent.includes("qa-publico")));
  if(scene==="gallery")await until(()=>d.querySelector(".cgaPickerThumb img")?.naturalWidth===320);
  await frames();geometry(d,scene);check("dialog labeled",d.getAttribute("aria-label")===label);check("dialog no horizontal overflow",d.scrollWidth<=d.clientWidth+1);check("dialog close accessible",Boolean(byLabel(d,"Cerrar selector")));check("picker close local SVG",localAction(byLabel(d,"Cerrar selector"),"close"));check("picker close touch target",byLabel(d,"Cerrar selector").getBoundingClientRect().height>=(innerWidth<=600?44:40));
  if(scene==="gallery"){const star=d.querySelector(".cgaPickerStar");check("gallery favorite shared SVG and state",localAction(star,"star")&&star.getAttribute("aria-pressed")==="true");const thumb=d.querySelector(".cgaPickerThumb");check("gallery thumbnail bounded",thumb.getBoundingClientRect().height<=181);check("gallery actions within visible dialog",d.querySelector(".cgaPickerImage").getBoundingClientRect().bottom<=d.getBoundingClientRect().bottom+d.scrollHeight-d.clientHeight+1);}
  if(scene==="links"){const apply=button(d,"Aplicar enlace");check("link primary distinguished",getComputedStyle(apply).backgroundColor!==getComputedStyle(button(d,"Cancelar enlace")).backgroundColor);}
 }else if(scene==="notification"){
  const host=el("visualScene");host.hidden=false;host.append(node("h2","Notificación de prueba"));notice("No se pudo completar la operación de prueba.",true);await frames();geometry(status,"notification");check("actual error notice",!status.hidden&&status.dataset.error==="true"&&status.getAttribute("role")==="status"&&Boolean(byLabel(status,"Cerrar mensaje")));check("notice close local SVG",localAction(byLabel(status,"Cerrar mensaje"),"close"));check("notice close touch target",byLabel(status,"Cerrar mensaje").getBoundingClientRect().height>=(innerWidth<=600?44:40));
 }else throw Error("Unknown visual scene");
 check("document no horizontal overflow",document.documentElement.scrollWidth<=innerWidth+1);
 document.body.dataset.qa="pass";
}catch(e){document.body.dataset.qa="fail";document.body.dataset.error=e.message;}
finally{document.body.dataset.report=JSON.stringify({status:document.body.dataset.qa,error:document.body.dataset.error||null,width:innerWidth,theme,scene,checks});}
