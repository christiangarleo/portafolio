import {attachMailFormat} from "/admin/mail-format-ui.js";
import {canReleaseDraftAttempt} from "/admin/mail-drafts.js";
import {outgoingRichV2,parseRichV2,parseFiles,decodeOutgoing,fileName,fileDigest,checkFileBytes,validateFileDescriptor} from "/admin/mail-format.js";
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
let enabled=true,calls=[],confirmations=[],writes=[],removed=false,nextResult=null;
const sb={functions:{invoke:async(name,{body})=>{
 if(body.action==="capabilities")return {data:{status:"ok",multi_recipient:enabled}};
 calls.push({name,body});const result=nextResult;nextResult=null;return {data:{status:result||(body.action==="schedule"?"scheduled":"accepted")}};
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
 const actionIcon=(b,name)=>b?.querySelectorAll(":scope > svg.cgaIcon").length===1&&b.querySelector("svg").getAttribute("aria-hidden")==="true"&&b.querySelector("use")?.getAttribute("href")==="/theme/icons.svg?v=20261208-i00#"+name&&Boolean(b.getAttribute("aria-label"));
 const min=form.querySelector(".cgaComposerMin"),max=form.querySelector(".cgaComposerMax"),close=form.querySelector(".cgaComposerClose"),discard=form.querySelector(".cgaComposerDiscard");
 await until(()=>actionIcon(min,"minimize")&&actionIcon(max,"maximize")&&actionIcon(close,"close")&&actionIcon(discard,"trash"));
 check("window controls use shared local icons",true);
 if(!capture){
  min.click();await until(()=>actionIcon(min,"restore-window"));check("minimize icon and expanded state",form.dataset.minimized==="true"&&min.getAttribute("aria-expanded")==="false");
  min.click();await until(()=>actionIcon(min,"minimize"));max.click();await until(()=>actionIcon(max,"restore-window"));check("maximize icon and pressed state",form.dataset.maximized==="true"&&max.getAttribute("aria-pressed")==="true");
  max.click();await until(()=>actionIcon(max,"maximize"));check("restore leaves draft intact",form.dataset.maximized==="false"&&el(field("CCO").htmlFor).value===fields.bcc);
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
  saved={...legacy,v:2,recipient_fields:fields};removed=false;nextResult="uncertain_previous";
  await openMailboxComposer(root);await pause(100);
  const rejected=root.querySelector("form");rejected.querySelector('button[type="submit"]').click();
  await until(()=>calls.length===3&&saved?.attempt===null&&!rejected.querySelector('button[type="submit"]').disabled);
  check("fresh definitive block releases draft but does not resend",!removed&&saved.recipient_fields.bcc===fields.bcc);
  rejected.querySelector(".cgaComposerDiscard").click();await until(()=>!root.querySelector("form"));
  saved={...legacy,v:2,recipient_fields:fields};enabled=false;removed=false;
  await openMailboxComposer(root);await pause(100);
  const restored=root.querySelector("form");restored.querySelector('button[type="submit"]').click();await pause(150);
  check("disabled backend cannot drop BCC",calls.length===3&&root.textContent.includes("no está habilitado")&&!removed);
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

  // UX-24 exercises the same editor in composer and signature modes.
  const assetId="88000000-0000-4000-8000-000000000001";
  const canvas=document.createElement("canvas");canvas.width=520;canvas.height=260;canvas.getContext("2d").fillRect(0,0,520,260);const imageURL=canvas.toDataURL("image/png");
  const richSeed=outgoingRichV2({v:2,b:[{k:"p",r:[["ABCDE",{m:3,c:"#ff0000",h:"#ffff00",l:"https://example.invalid/"}]]},{k:"asset",x:assetId,w:120}]});
  const labelButton=(host,label)=>host.querySelector('button[aria-label="'+label+'"]');
  for(const signatureEditor of [false,true]){
   const mode=signatureEditor?"signature":"composer",host=document.createElement("section"),source=document.createElement("textarea");source.value=richSeed;host.append(source);document.body.append(host);
   const fmt=attachMailFormat(source,{richVersion:2,signatureEditor,assetLibrary:{preview:async()=>imageURL,list:async()=>[]}});
   host.append(fmt.element);check(mode+" editor mounted in document",fmt.editor.isConnected&&host.contains(fmt.element));
   await until(()=>fmt.editor.querySelector("img")?.naturalWidth===520);
   const img=fmt.editor.querySelector("img");img.click();
   const field=host.querySelector('input[aria-label="Ancho de imagen en px"]');check(mode+" resize controls",!!field&&!field.closest(".cgaMailImageTools").hidden);
   field.value="173";field.dispatchEvent(new Event("change"));check(mode+" custom width serialized",parseRichV2(fmt.source()).b.find(b=>b.k==="asset").w===173);
   field.value="801";field.dispatchEvent(new Event("change"));check(mode+" out of bounds rejected",parseRichV2(fmt.source()).b.find(b=>b.k==="asset").w===173);
   labelButton(host,"Alinear imagen: Centro").click();check(mode+" image alignment serialized",parseRichV2(fmt.source()).b.find(b=>b.k==="asset").a==="center");
   labelButton(host,"Tamaño original").click();check(mode+" natural width restored",parseRichV2(fmt.source()).b.find(b=>b.k==="asset").w===520);
   labelButton(host,"Ancho 120 px").click();
   const handle=labelButton(host,"Redimensionar imagen desde esquina inferior derecha");
   handle.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight",shiftKey:true,bubbles:true,cancelable:true}));
   check(mode+" keyboard resize",parseRichV2(fmt.source()).b.find(b=>b.k==="asset").w===130);
   // Synthetic pointer dispatch tests width math and touch/cancel handling; no claim of physical hardware testing.
   const origCapture=handle.setPointerCapture;handle.setPointerCapture=()=>{};
   const r=img.getBoundingClientRect();handle.dispatchEvent(new PointerEvent("pointerdown",{pointerId:7,pointerType:"touch",button:0,clientX:r.right,clientY:r.bottom,bubbles:true,cancelable:true}));
   handle.dispatchEvent(new PointerEvent("pointermove",{pointerId:7,pointerType:"touch",clientX:r.right+20,clientY:r.bottom+10,bubbles:true}));
   handle.dispatchEvent(new PointerEvent("pointerup",{pointerId:7,pointerType:"touch",clientX:r.right+20,clientY:r.bottom+10,bubbles:true}));
   handle.setPointerCapture=origCapture;check(mode+" pointer resize serialized",parseRichV2(fmt.source()).b.find(b=>b.k==="asset").w>130);
   check(mode+" proportional image",getComputedStyle(img).height!=="0px"&&Math.abs(img.getBoundingClientRect().width/img.getBoundingClientRect().height-2)<0.08);
   const savedImage=parseRichV2(fmt.source()).b.find(b=>b.k==="asset");source.value=fmt.source();source.dispatchEvent(new Event("input"));await until(()=>fmt.editor.querySelector("img")?.naturalWidth===520);
   check(mode+" reopened image layout",JSON.stringify(parseRichV2(fmt.source()).b.find(b=>b.k==="asset"))===JSON.stringify(savedImage));
   if(!signatureEditor)labelButton(host,"Mostrar u ocultar formato").click();
   const walker=document.createTreeWalker(fmt.editor,NodeFilter.SHOW_TEXT);let text;while((text=walker.nextNode())&&text.textContent!=="ABCDE"){}if(!text)throw Error("missing colored fixture");
   const sel=window.getSelection(),range=document.createRange();fmt.editor.focus();range.setStart(text,1);range.setEnd(text,4);sel.removeAllRanges();sel.addRange(range);fmt.editor.dispatchEvent(new Event("mouseup"));
   labelButton(host,"Colores").click();labelButton(host,"Automático").click();
   const styles=()=>parseRichV2(fmt.source()).b.flatMap(b=>(b.r||[]).flatMap(([t,s={}])=>[...t].map(ch=>({ch,...s}))));
   let runs=styles();check(mode+" selected foreground only reset",runs[0].c==="#ff0000"&&runs[1].c===undefined&&runs[1].h==="#ffff00"&&runs[1].m===3&&runs[1].l==="https://example.invalid/"&&runs[4].c==="#ff0000");
   labelButton(host,"Colores").click();labelButton(host,"Sin color").click();runs=styles();
   check(mode+" selected background only reset",runs[1].h===undefined&&runs[1].c===undefined&&runs[1].m===3&&runs[1].l==="https://example.invalid/"&&runs[0].h==="#ffff00"&&runs[4].h==="#ffff00");
   const coloredLast=[...fmt.editor.querySelectorAll("a")].at(-1);const walker2=document.createTreeWalker(coloredLast,NodeFilter.SHOW_TEXT);let last;while((last=walker2.nextNode())&&!last.textContent.includes("E")){}if(!last)throw Error("missing final colored text");
   const caret=document.createRange();caret.setStart(last,last.textContent.indexOf("E"));caret.collapse(true);fmt.editor.focus();sel.removeAllRanges();sel.addRange(caret);fmt.editor.dispatchEvent(new Event("mouseup"));
   labelButton(host,"Colores").click();labelButton(host,"Automático").click();
   document.execCommand("insertText",false,"X");runs=styles();const inserted=runs.find(x=>x.ch==="X");
   check(mode+" subsequent typing resets foreground",!!inserted&&inserted.c===undefined&&inserted.h==="#ffff00"&&inserted.m===3&&runs.every(x=>x.ch!=="\u200b"));
   const serialized=fmt.source();source.value=serialized;source.dispatchEvent(new Event("input"));
   check(mode+" color roundtrip canonical",fmt.source()===serialized&&!fmt.source().includes("data-cga-reset"));

   // Image organization shares the file preference service across editor modes.
   const ids=[assetId,"88000000-0000-4000-8000-000000000002","88000000-0000-4000-8000-000000000003","88000000-0000-4000-8000-000000000004","88000000-0000-4000-8000-000000000005"];
   const imageRows=ids.map((id,i)=>({id,name:"fixture-image-"+i+".png",library_title:["Firma sintética","Campaña sintética","Cuarentena sintética","Archivada sintética","Vencida sintética"][i],mime:"image/png",size:400,scan_status:i===2?"pending":"clean",sha:"sha-"+i,scan_sha:i===2?null:"sha-"+i,library_archived:i===3,library_expires_at:i===4?"2020-01-01T00:00:00Z":null}));
   const imagePrefs=new Map([[ids[0],{favorite:true,tags:["Firma"],last_used_at:null}],[ids[1],{favorite:false,tags:["Campaña"],last_used_at:new Date().toISOString()}]]);
   const previewCalls=[],writes=[];let failPrefs=false;
   const library={list:async()=>imageRows,get:async id=>imageRows.find(r=>r.id===id),preview:async id=>{previewCalls.push(id);if(id===ids[2])throw Error("quarantine preview called");return imageURL;},listFilePreferences:async()=>{if(failPrefs)throw Error("fixture preferences unavailable");return new Map(imagePrefs);},setTags:async(id,tags)=>{const next={...(imagePrefs.get(id)||{}),tags};imagePrefs.set(id,next);writes.push({id,tags});return next;},setFavorite:async(id,favorite)=>{const next={...(imagePrefs.get(id)||{}),favorite};imagePrefs.set(id,next);return next;},markRecent:async id=>{const next={...(imagePrefs.get(id)||{}),last_used_at:new Date().toISOString()};imagePrefs.set(id,next);return next;}};
   const galleryHost=document.createElement("section"),gallerySource=document.createElement("textarea");gallerySource.value="Texto sintético";galleryHost.append(gallerySource);document.body.append(galleryHost);const galleryFormat=attachMailFormat(gallerySource,{richVersion:2,signatureEditor,assetLibrary:library});galleryHost.append(galleryFormat.element);
   const openGallery=async()=>{labelButton(galleryHost,"Insertar imagen").click();const d=galleryHost.querySelector('dialog[aria-label="Insertar imagen"]');await until(()=>d.open&&d.querySelector(".cgaPickerGallery").dataset.state==="ready");return d;};
   const g=await openGallery(),cards=()=>[...g.querySelectorAll(".cgaPickerImage")],card=id=>cards().find(x=>x.dataset.fileId===id),tab=t=>[...g.querySelectorAll(".cgaPickerTabs button")].find(x=>x.textContent===t),layout=t=>[...g.querySelectorAll(".cgaPickerLayout button")].find(x=>x.textContent===t),tagFilter=g.querySelector('select[aria-label="Filtrar imágenes por etiqueta"]');
   check(mode+" gallery excludes archived and expired",cards().length===3&&!card(ids[3])&&!card(ids[4]));
   await until(()=>card(ids[0]).querySelector("img")?.naturalWidth===520);
   check(mode+" gallery clean thumbnail and quarantine",!previewCalls.includes(ids[2])&&card(ids[2]).querySelector('button[aria-label="Insertar fixture-image-2.png"]').disabled&&!card(ids[2]).querySelector("img"));
   tab("Favoritos").click();check(mode+" gallery favorites",cards().length===1&&!!card(ids[0]));
   tab("Recientes").click();check(mode+" gallery recents",cards().length===1&&!!card(ids[1]));
   tab("Todas las imágenes").click();tagFilter.value="Firma";tagFilter.dispatchEvent(new Event("change"));check(mode+" gallery private tag filter",cards().length===1&&!!card(ids[0]));
   layout("Lista").click();check(mode+" gallery list preserves filter",g.querySelector(".cgaPickerGallery").dataset.presentation==="list"&&cards().length===1);
   card(ids[0]).querySelector(".cgaPickerTagEdit").click();const field2=g.querySelector(".cgaPickerTagInput");field2.value="Marca, marca";[...g.querySelectorAll(".cgaPickerTagEditor button")].find(x=>x.textContent==="Guardar etiquetas").click();check(mode+" gallery rejects duplicate tags",writes.length===0&&g.textContent.includes("No repitas etiquetas"));
   field2.value="Firma, Marca";[...g.querySelectorAll(".cgaPickerTagEditor button")].find(x=>x.textContent==="Guardar etiquetas").click();await until(()=>writes.length===1&&!g.querySelector(".cgaPickerTagEditor"));check(mode+" gallery tags saved",imagePrefs.get(ids[0]).tags.join(",")==="Firma,Marca");
   tagFilter.value="Marca";tagFilter.dispatchEvent(new Event("change"));layout("Cuadrícula").click();check(mode+" gallery grid preserves tag",cards().length===1&&!!card(ids[0]));
   tagFilter.value="";tagFilter.dispatchEvent(new Event("change"));card(ids[1]).querySelector(".cgaPickerStar").click();await until(()=>imagePrefs.get(ids[1]).favorite&&card(ids[1])?.querySelector(".cgaPickerStar")?.getAttribute("aria-pressed")==="true");
   labelButton(g,"Cerrar selector").click();await openGallery();check(mode+" gallery preferences reload",card(ids[0]).textContent.includes("Marca")&&card(ids[1]).querySelector(".cgaPickerStar").getAttribute("aria-pressed")==="true");
   labelButton(g,"Cerrar selector").click();failPrefs=true;await openGallery();check(mode+" gallery read failure preserves basic insert",!g.querySelector(".cgaPickerTagEdit")&&!g.querySelector(".cgaPickerStar")&&!card(ids[1]).querySelector('button[aria-label="Insertar fixture-image-1.png"]').disabled);
   card(ids[1]).querySelector('button[aria-label="Insertar fixture-image-1.png"]').click();await until(()=>!g.open&&galleryFormat.editor.querySelector('img[data-cga-asset="'+ids[1]+'"]'));
   check(mode+" gallery insertion preserves draft",parseRichV2(galleryFormat.source()).b.some(b=>b.k==="asset"&&b.x===ids[1])&&galleryFormat.editor.textContent.includes("Texto sintético"));
   galleryHost.remove();
   host.remove();
  }

  // File input, drop, quarantine, actual rich manifest and Share UI, all adapters local.
  {
   const host=document.createElement("section"),source=document.createElement("textarea");source.value="Borrador de archivos";host.append(source);document.body.append(host);
   const rows=new Map(),uploads=[],shares=[],recent=[];let seq=0;
   const newId=()=> "89000000-0000-4000-8000-"+String(++seq).padStart(12,"0");
   const pdfBytes=new TextEncoder().encode("%PDF-1.4\nfixture");
   const pdfId=newId(),pdfSha=await fileDigest(pdfBytes),pdf={id:pdfId,name:"propuesta.pdf",mime:"application/pdf",size:pdfBytes.length,sha:pdfSha,scan_status:"clean",scan_sha:pdfSha,library_kind:"general",library_title:"Propuesta sintética",library_archived:false,library_expires_at:null};rows.set(pdfId,pdf);
   const library={
    listAttachments:async()=>[...rows.values()].filter(r=>r.scan_status==="clean"&&!r.library_archived&&r.library_expires_at==null),selectAttachment:async id=>rows.get(id),listShareable:async()=>[pdf],listShares:async()=>({items:[{file_id:pdfId,access:"public",slug:"qa-publico",expires:null,downloadLimit:null},{file_id:pdfId,access:"private",slug:"qa-privado",expires:null,downloadLimit:null},{file_id:pdfId,access:"protected",slug:"qa-protegido",expires:null,downloadLimit:null}]}),
    list:async()=>[...rows.values()].filter(r=>r.mime.startsWith("image/")),get:async id=>rows.get(id),listFilePreferences:async()=>new Map(),
    markRecent:async id=>{recent.push(id);return {};},
    upload:async(file,reusable)=>{const {name,mime}=fileName(file.name),bytes=new Uint8Array(await file.arrayBuffer());checkFileBytes(bytes,mime);const sha=await fileDigest(bytes),id=newId(),row={id,name,mime,size:bytes.length,sha,scan_status:"pending",scan_sha:null,library_archived:false,library_expires_at:null};rows.set(id,row);uploads.push({id,reusable,name});return row;},
    preview:async id=>{const r=rows.get(id);if(r.scan_status!=="clean"||r.scan_sha!==r.sha)throw Error("No verificada");return imageURL;},
    descriptor:(r,d)=>validateFileDescriptor({id:r.id,name:r.name,mime:r.mime,size:r.size,sha:r.sha,d}),
    sharePDF:async(id,args)=>{shares.push({id,args});return {url:"https://compartir.christianarleo.com/"+args.slug,access:args.access};}
   };
   const fmt=attachMailFormat(source,{richVersion:2,assetLibrary:library,shareDownloads:"cloudflare"});host.append(fmt.element);
   const byLabel=s=>labelButton(host,s),fileInput=host.querySelector('input[aria-label="Elegir archivos adjuntos"]'),choose=(input,files)=>{const dt=new DataTransfer();for(const f of files)dt.items.add(f);input.files=dt.files;input.dispatchEvent(new Event("change",{bubbles:true}));},drop=(target,files)=>{const dt=new DataTransfer();for(const f of files)dt.items.add(f);target.dispatchEvent(new DragEvent("drop",{dataTransfer:dt,bubbles:true,cancelable:true}));};
   byLabel("Adjuntar archivos").click();let picker=host.querySelector('dialog[aria-label="Adjuntar archivos"]');await until(()=>picker.open&&picker.textContent.includes("Propuesta sintética"));labelButton(picker,"Cerrar selector").click();
   choose(fileInput,[new File(["Texto local"],"local.txt")]);await until(()=>uploads.length===1&&!fmt.isFileBusy());check("PC input routes real file into attachment draft",uploads[0].reusable===false&&fmt.draftState().attachments[0]===uploads[0].id);
   let blocked=false;try{await fmt.filesPayload();}catch(e){blocked=e.message.includes("antivirus");}check("quarantine attachment blocks final manifest",blocked);
   rows.get(uploads[0].id).scan_status="clean";rows.get(uploads[0].id).scan_sha=rows.get(uploads[0].id).sha;
   drop(host.querySelector(".cgaMailActions"),[new File([pdfBytes],"drop.pdf")]);await until(()=>uploads.length===2&&!fmt.isFileBusy());check("toolbar drop adds attachment",uploads[1].reusable===false&&fmt.draftState().attachments.length===2);
   const second=rows.get(uploads[1].id);second.scan_status="clean";second.scan_sha=second.sha;
   const packed=await fmt.filesPayload();check("actual composer produces canonical two-file envelope",packed.format==="cga-files-v1"&&parseFiles(packed.body).a.length===2&&parseFiles(packed.body).a.every(x=>x.d==="a"));
   second.library_archived=true;blocked=false;try{await fmt.filesPayload();}catch(e){blocked=e.message.includes("archivados");}check("archive after selection blocks final manifest",blocked);second.library_archived=false;
   const before=uploads.length;choose(fileInput,[new File(["not a PDF"],"wrong.pdf")]);await until(()=>!fmt.isFileBusy());check("invalid signature does not alter attachment draft",uploads.length===before&&fmt.draftState().attachments.length===2);
   byLabel("Insertar imagen").click();const imageDialog=host.querySelector('dialog[aria-label="Insertar imagen"]');await until(()=>imageDialog.open&&["empty","ready"].includes(imageDialog.querySelector(".cgaPickerGallery").dataset.state));const imageInput=imageDialog.querySelector('input[aria-label="Cargar imagen"]');const pngBlob=await (await fetch(imageURL)).blob();
   choose(imageInput,[new File([pngBlob],"pending.png",{type:"image/png"})]);await until(()=>uploads.length===3&&!fmt.isFileBusy());check("image upload remains quarantined without inline insertion",uploads[2].reusable===true&&!fmt.editor.querySelector("img"));
   labelButton(imageDialog,"Cerrar selector").click();const pending=rows.get(uploads[2].id);pending.scan_status="clean";pending.scan_sha=pending.sha;
   byLabel("Insertar imagen").click();await until(()=>imageDialog.querySelector('button[aria-label="Insertar pending.png"]')&&!imageDialog.querySelector('button[aria-label="Insertar pending.png"]').disabled);labelButton(imageDialog,"Insertar pending.png").click();await until(()=>!imageDialog.open&&!fmt.isFileBusy()&&fmt.editor.querySelector("img[data-cga-asset]"));
   const combined=await fmt.filesPayload();check("inline image CID manifest matches attachment payload",parseFiles(combined.body).a.some(x=>x.id===pending.id&&x.d==="i")&&parseFiles(combined.body).a.length===3&&decodeOutgoing(combined.body,combined.format).html.includes("cid:cga-"+pending.id));
   const oldDraft=fmt.draftState();fmt.restoreDraft(oldDraft);check("draft reload keeps attachments and inline reference",fmt.draftState().attachments.length===2&&parseRichV2(fmt.source()).b.some(b=>b.k==="asset"&&b.x===pending.id));
   byLabel("Enlace").click();const link=host.querySelector('dialog[aria-label="Enlace"]');await until(()=>link.open&&labelButton(link,"Reutilizar Propuesta sintética qa-publico"));
   check("only existing public Share URL can be reused",!labelButton(link,"Reutilizar Propuesta sintética qa-privado")&&!labelButton(link,"Reutilizar Propuesta sintética qa-protegido"));
   link.querySelector('input[aria-label="Texto para mostrar"]').value="No permitido";link.querySelector('input[aria-label="URL HTTPS"]').value="javascript:alert(1)";[...link.querySelectorAll("button")].find(x=>x.textContent==="Aplicar enlace").click();check("non HTTPS link rejected",link.open&&!fmt.editor.querySelector('a[href^="javascript:"]'));
   labelButton(link,"Reutilizar Propuesta sintética qa-publico").click();check("existing public link inserted without issuance",!link.open&&fmt.editor.querySelector('a[href="https://compartir.christianarleo.com/qa-publico"]')&&shares.length===0);
   byLabel("Enlace").click();await until(()=>link.open&&labelButton(link,"Compartir Propuesta sintética"));labelButton(link,"Compartir Propuesta sintética").click();await until(()=>document.querySelector('dialog.cgaShareDialog[open]'));
   let config=document.querySelector('dialog.cgaShareDialog[open]');[...config.querySelectorAll("button")].find(b=>b.textContent==="Cancelar").click();await until(()=>!fmt.isFileBusy());check("cancel Share configuration performs no issuance",shares.length===0&&link.open);
   labelButton(link,"Compartir Propuesta sintética").click();await until(()=>document.querySelector('dialog.cgaShareDialog[open]'));
   config=document.querySelector('dialog.cgaShareDialog[open]');config.querySelector("#cgaShareName").value="qa-nuevo";config.querySelector("#cgaShareDays").value="7";config.querySelector(".cgaShareConsent input").checked=true;config.querySelector('button[type="submit"]').click();await until(()=>shares.length===1&&document.querySelector('dialog.cgaShareDialog[open] textarea[aria-label="URL generada"]'));
   const copyDialog=document.querySelector('dialog.cgaShareDialog[open]');[...copyDialog.querySelectorAll("button")].find(b=>b.textContent==="Cerrar").click();await until(()=>!fmt.isFileBusy());check("new CGA link inserted only after explicit consent",shares[0].id===pdfId&&shares[0].args.access==="public"&&shares[0].args.days===7&&fmt.editor.querySelector('a[href="https://compartir.christianarleo.com/qa-nuevo"]'));
   host.remove();
  }

 }
 document.body.dataset.qa="pass";
}catch(e){document.body.dataset.qa="fail";document.body.dataset.error=e.message;}
finally{document.body.dataset.report=JSON.stringify({status:document.body.dataset.qa,error:document.body.dataset.error||null,width:innerWidth,theme:q.get("theme"),checks});}
