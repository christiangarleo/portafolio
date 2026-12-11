import {attachMailFormat} from "./mail-format-ui.js?v=26-svg";
import {editSignature,removeSignature,SIGNATURE_LIMIT,SIGNATURE_BODY_LIMIT,SIGNATURE_PRO_BODY_LIMIT} from "./mail-signatures.js?v=3";
export function createSignatureManager({root,store,accounts,confirm,richVersion=1,assetLibrary=null}){
 const bodyLimit=richVersion===2?SIGNATURE_PRO_BODY_LIMIT:SIGNATURE_BODY_LIMIT;
 let original=null,epoch=0,working=false;
 const make=(tag,text)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;return x;};
 const button=(text)=>{const x=make("button",text);x.type="button";return x;};
 const toggle=button("Administrar firmas"),panel=make("dialog");panel.id="cgaSignatureDialog";panel.className="cgaSignatureDialog cgaFormControls";toggle.setAttribute("aria-haspopup","dialog");toggle.setAttribute("aria-controls",panel.id);toggle.setAttribute("aria-expanded","false");panel.setAttribute("aria-labelledby","cgaSignatureTitle");
 const title=make("h2","Firmas de correo");title.id="cgaSignatureTitle";const close=button("×");close.className="cgaSignatureClose";close.setAttribute("aria-label","Cerrar firmas");close.dataset.cgaIconOnly="close";const header=make("div");header.className="cgaSignatureHeader";header.append(title,close);const intro=make("p","Creá hasta cuatro firmas y elegí una predeterminada por cuenta. Solo datos profesionales destinados a compartirse. No guardes información privada ni claves.");
 const list=make("select");list.setAttribute("aria-label","Firmas guardadas");
 const refresh=button("Actualizar"),newButton=button("Nueva firma"),del=button("Eliminar firma"),save=button("Guardar firma");
 const name=make("input");name.id="cgaSignatureName";name.maxLength=48;name.required=true;name.placeholder="Ej.: Profesional ES";
 const account=make("select");account.id="cgaSignatureAccount";for(const a of accounts)account.append(new Option(a,a));
 const body=make("textarea");body.id="cgaSignatureBody";body.rows=5;body.maxLength=bodyLimit;
 const preferred=make("input");preferred.id="cgaSignatureDefault";preferred.type="checkbox";preferred.style.cssText="width:auto;min-height:0;margin-right:6px";
 const status=make("p","");status.id="cgaSignatureStatus";status.setAttribute("role","status");
 function field(label,control){const wrap=make("label",label);wrap.style.cssText="display:grid;gap:4px;margin-block:8px";wrap.append(control);return wrap;}
 const isDefault=make("label");isDefault.append(preferred,document.createTextNode("Usar por defecto en esta cuenta"));
 const actions=make("div");actions.style.cssText="display:flex;flex-wrap:wrap;gap:8px";actions.append(refresh,newButton,del);
 const format=attachMailFormat(body,{defaultRich:true,maxLength:bodyLimit,label:"Contenido de la firma",signatureEditor:true,richVersion,assetLibrary});
 function restrict(){body.maxLength=bodyLimit;}body.addEventListener("input",restrict);restrict();
 const content=make("div");content.className="cgaSignatureContent";content.append(intro,field("Firma",list),actions,field("Nombre",name),field("Cuenta",account),format.element,body,isDefault);const footer=make("div");footer.className="cgaSignatureFooter";const cancel=button("Cerrar");footer.append(status,cancel,save);panel.append(header,content,footer);
 root.replaceChildren(toggle,panel);
 let selected="",editing=false,baseline="",closing=false,onClose=null,returnFocus=null;
 const draft=()=>JSON.stringify([name.value,account.value,format.draftValue(),preferred.checked]);
 async function requestClose(){if(working||closing||!panel.open)return;closing=true;const g=epoch;try{if(editing&&draft()!==baseline&&!await confirm("¿Cerrar sin guardar los cambios de esta firma?"))return;if(g===epoch&&panel.open)panel.close();}finally{closing=false;}}
 close.onclick=cancel.onclick=()=>void requestClose();panel.addEventListener("cancel",event=>{event.preventDefault();void requestClose();});panel.addEventListener("close",()=>{toggle.setAttribute("aria-expanded","false");const target=returnFocus||toggle;returnFocus=null;if(target.isConnected&&!target.disabled&&target.getClientRects().length)target.focus({preventScroll:true});const done=onClose;onClose=null;done?.();});
 function fill(id){
  const item=original?.items.find(x=>x.id===id);selected=item?.id||"";editing=true;
  list.value=selected;name.value=item?.name||"";account.value=item?.account||accounts[0];body.value=item?.body||"";preferred.checked=!!item&&original.defaults[item.account]===item.id;body.dispatchEvent(new Event("input"));restrict();del.disabled=!item;save.disabled=false;baseline=draft();
 }
 function render(data,id=""){original=data;list.replaceChildren(new Option("Nueva firma",""),...data.items.map(x=>new Option(x.name+" · "+x.account,x.id)));fill(id);}
 function reset(){onClose=null;returnFocus=null;epoch++;original=null;editing=false;baseline="";if(panel.open)panel.close();toggle.setAttribute("aria-expanded","false");list.replaceChildren();name.value="";body.value="";preferred.checked=false;status.textContent="";body.dispatchEvent(new Event("input"));restrict();}
 async function run(fn){if(working)return;working=true;const g=epoch;const controls=[toggle,close,cancel,refresh,newButton,del,save,list,name,account,body,preferred];controls.forEach(x=>x.disabled=true);format.lock(true);
  try{await fn(()=>{if(g!==epoch)throw Error("Sesión modificada.");});}catch(e){if(g===epoch){status.textContent=e.message||"No se pudo completar.";original=null;editing=false;}}
  finally{working=false;controls.forEach(x=>x.disabled=false);format.lock(false);save.disabled=!editing;del.disabled=!editing||!selected;restrict();}
 }
 async function load(guard){const data=await store.refresh();guard();render(data,data.items[0]?.id);status.textContent=data.items.length?"Firmas actualizadas.":"Todavía no tenés firmas guardadas.";}
 async function open(done=null){if(panel.open||working)return;onClose=done;returnFocus=document.activeElement;try{panel.showModal();toggle.setAttribute("aria-expanded","true");await run(load);if(panel.open&&!working)close.focus({preventScroll:true});}catch{toggle.setAttribute("aria-expanded","false");onClose=null;returnFocus=null;}};toggle.onclick=()=>void open();
 refresh.onclick=()=>void run(load);
 list.onchange=()=>{if(original)fill(list.value);};
 account.onchange=()=>{preferred.checked=!!selected&&original?.defaults[account.value]===selected;};
 newButton.onclick=()=>{if(!original)return;if(original.items.length>=SIGNATURE_LIMIT){status.textContent="Alcanzaste el límite de firmas.";return;}fill("");name.focus();};
 save.onclick=()=>{let source;try{source=format.source();}catch(e){status.textContent=e.message;return;}void run(async guard=>{
  if(!original||!editing)throw Error("Actualizá las firmas antes de guardar.");
  const id=selected||crypto.randomUUID(),item={id,name:name.value,account:account.value,body:source};
  const next=editSignature(original,item,preferred.checked,accounts);const saved=await store.save(next,original);guard();render(saved,id);status.textContent="Firma guardada.";
 });};
 del.onclick=()=>void run(async guard=>{if(!original||!selected)return;if(!await confirm("¿Eliminar esta firma? Los correos ya enviados no cambian."))return;guard();const saved=await store.save(removeSignature(original,selected,accounts),original);guard();render(saved,saved.items[0]?.id);status.textContent="Firma eliminada.";});
 return {reset,open,isBusy:()=>working||store.isBusy()};
}
