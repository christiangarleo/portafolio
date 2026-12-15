import { visibleResources,resourceKey,reusablePublicLink,canPreviewPDF } from "./resource-picker.mjs?v=3-own-cv";
import {normalizeFileTags} from "./file-preferences.mjs?v=1";
import { canShare, issueCatalogLink } from "./share-ui.js?v=10-integral";
import {fileUsageAllowed,renderMail,outgoingBody,outgoingRichV2,decodeOutgoing,PREFIX_V2,MAIL_FONTS,MAIL_SIZES,MAIL_ASSETS,sentText,parseRichV2,renderRichV2,FILE_UUID,FILE_COUNT,FILE_TOTAL,IMAGE_TYPES,inlineFileIds,packFiles} from "./mail-format.js?v=5-own-cv";
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const safeURL=s=>{try{const u=new URL(s);return u.protocol==="https:"&&!u.username&&!u.password&&!/[)\s]/.test(u.href)&&u.href.length<=1000?u.href:null;}catch{return null;}};
// A visual representation of the existing safe V1 mail grammar.
function lines(root){
 const out=[];let line={kind:"",runs:[]};
 const flush=(force=false)=>{if(force||line.runs.length)out.push(line);line={kind:"",runs:[]};};
 function add(text,marks,href){text=text.replace(/\u00a0/g," ");if(!text)return;const key=marks.join(","),last=line.runs.at(-1);if(last&&last.key===key&&last.href===href)last.text+=text;else line.runs.push({text,key,href});}
 function walk(n,marks=[],href=""){
  if(n.nodeType===3){n.textContent.split(/\r?\n/).forEach((p,i)=>{if(i)flush(true);add(p,marks,href);});return;}if(n.nodeType!==1)return;
  const tag=n.tagName;if(tag==="BR"){flush(true);return;}
  if(tag==="UL"||tag==="OL"){flush();for(const li of n.children){if(li.tagName!=="LI")throw Error("Lista no compatible.");line.kind=tag.toLowerCase();for(const child of li.childNodes){if(child.nodeType===1&&["UL","OL","DIV","P","BR"].includes(child.tagName)){if(child.tagName==="BR"&&li.childNodes.length===1)continue;throw Error("No se admiten listas anidadas ni saltos dentro de una viñeta.");}walk(child,marks,href);}flush(true);}return;}
  if(tag==="DIV"||tag==="P"){flush();const start=out.length;for(const child of n.childNodes){if(child.nodeType===1&&child.tagName==="BR"&&n.childNodes.length===1)continue;walk(child,marks,href);}flush(out.length===start);return;}
  const next=[...marks];const mark=({B:"b",STRONG:"b",I:"i",EM:"i",U:"u"})[tag];if(mark&&!next.includes(mark))next.push(mark);
  if(tag==="A"){href=safeURL(n.getAttribute("href")||"");if(!href)throw Error("Usá enlaces HTTPS válidos.");}
  if(!["B","STRONG","I","EM","U","A","SPAN"].includes(tag))throw Error("Formato no compatible. Usá Quitar formato.");
  if(n.hasAttribute("style")){const s=n.style;if((s.fontWeight==="bold"||Number(s.fontWeight)>=600)&&!next.includes("b"))next.push("b");if(s.fontStyle==="italic"&&!next.includes("i"))next.push("i");if(s.textDecorationLine.includes("underline")&&!next.includes("u"))next.push("u");}
  next.sort();for(const child of n.childNodes)walk(child,next,href);
 }
 for(const child of root.childNodes)walk(child);flush();while(out.length&&!out.at(-1).runs.length&&!out.at(-1).kind)out.pop();while(out.length&&!out[0].runs.length&&!out[0].kind)out.shift();return out;
}
function load(editor,source){const t=document.createElement("template");t.innerHTML=renderMail(source||"").html;const root=t.content.firstElementChild;for(const e of root.querySelectorAll("[style]"))e.removeAttribute("style");editor.replaceChildren(...root.childNodes);if(!source)editor.replaceChildren();}
function serialize(editor,rich){
 const list=lines(editor);if(!rich)return list.map(l=>l.runs.map(r=>r.text).join("")).join("\n");
 let index=0,previous="";const source=list.map(l=>{if(l.kind!=="ol")index=0;else if(previous!=="ol")index=1;else index++;previous=l.kind;
  return (l.kind==="ul"?"- ":l.kind==="ol"?index+". ":"")+l.runs.map(({text,key,href})=>{if(key.includes(",")||(key&&href))throw Error("Por ahora aplicá un formato por fragmento; quitá el formato combinado.");if(href){if(/[\]\n]/.test(text))throw Error("Revisá el texto del enlace.");return "["+text+"]("+href+")";}const m=({b:"**",i:"_",u:"++"})[key];return m?m+text+m:text;}).join("");
 }).join("\n");
 if(source.length>5000)throw Error("El mensaje excede el límite.");const check=el("div");load(check,source);if(JSON.stringify(lines(check))!==JSON.stringify(list))throw Error("Hay formato o caracteres no compatibles. Quitá el formato o usá texto sin formato.");return source;
}

const fonts={sans:"Sans Serif",serif:"Serif",mono:"Ancho fijo",wide:"Wide",narrow:"Narrow",comic:"Comic Sans MS",garamond:"Garamond",georgia:"Georgia",tahoma:"Tahoma",trebuchet:"Trebuchet MS",verdana:"Verdana"};
const sizes={small:"Pequeño",normal:"Normal",large:"Grande",huge:"Enorme"},sizeCodes={small:"2",normal:"3",large:"5",huge:"7"};
const palette=["#000000","#434343","#666666","#999999","#cccccc","#efefef","#ffffff","#ff0000","#ff9900","#ffff00","#00ff00","#00ffff","#0000ff","#9900ff","#ff00ff","#f4cccc","#fce5cd","#fff2cc","#d9ead3","#d0e0e3","#c9daf8","#d9d2e9","#ead1dc","#ea9999","#f9cb9c","#ffe599","#b6d7a8","#a2c4c9","#a4c2f4","#b4a7d6","#d5a6bd","#e06666","#f6b26b","#ffd966","#93c47d","#76a5af","#6d9eeb","#8e7cc3","#c27ba0","#cc0000","#e69138","#f1c232","#6aa84f","#45818e","#3c78d8","#674ea7","#a64d79","#990000","#b45f06","#bf9000","#38761d","#134f5c","#1155cc","#351c75","#741b47","#660000","#783f04","#7f6000","#274e13","#0c343d","#1c4587","#20124d","#4c1130"];
function hexColor(value){
 const v=String(value).trim().toLowerCase();
 if(/^#[0-9a-f]{6}$/.test(v))return v;
 // Browser editing may rewrite opaque colors as names, shorthand or rgb().
 // Canonicalize only color tokens, not arbitrary CSS or transparent colors.
 if(!/^(?:[a-z]+|#[0-9a-f]{3,8}|rgba?\([\d\s.,%/]+\))$/.test(v)||["currentcolor","inherit","initial","unset","revert","transparent"].includes(v))throw Error("Color no compatible.");
 const ctx=document.createElement("canvas").getContext("2d");if(!ctx)throw Error("Color no compatible.");
 ctx.fillStyle="#010203";ctx.fillStyle=v;const first=ctx.fillStyle;
 ctx.fillStyle="#040506";ctx.fillStyle=v;const second=ctx.fillStyle;
 if(first!==second||!/^#[0-9a-f]{6}$/i.test(first))throw Error("Color no compatible.");
 return first.toLowerCase();
}
const normFont=s=>s.replace(/["']/g,"").replace(/\s*,\s*/g,",").trim().toLowerCase();
function fontKey(value){const v=normFont(value);const f=Object.keys(MAIL_FONTS).find(k=>normFont(MAIL_FONTS[k])===v)||Object.keys(MAIL_FONTS).find(k=>normFont(MAIL_FONTS[k]).split(",")[0]===v);if(!f)throw Error("Tipografía no compatible.");return f;}
function sizeKey(value){const v=Object.keys(sizeCodes).find(k=>sizeCodes[k]===value)||Object.keys(MAIL_SIZES).find(k=>MAIL_SIZES[k]+"px"===value);if(!v)throw Error("Tamaño no compatible.");return v;}
function richBlocks(root){
 const out=[];let active=null;const base={k:"p",a:"left",i:0};
 function block(ctx){return {k:ctx.k,...(ctx.a!=="left"?{a:ctx.a}:{}),...(ctx.i?{i:ctx.i}:{}),r:[]};}
 function flush(force=false,ctx=base){if(active){out.push(active);active=null;}else if(force)out.push(block(ctx));}
 function append(text,s,ctx){text=text.replace(/\u00a0/g," ").replace(/\t/g,"    ");if(!text)return;const b=block(ctx);if(active&&(active.k!==b.k||active.a!==b.a||active.i!==b.i))flush();if(!active)active=b;const style={};for(const k of ["m","f","z","c","h","l"])if(s[k])style[k]=s[k];const last=active.r.at(-1);if(last&&JSON.stringify(last[1]||{})===JSON.stringify(style))last[0]+=text;else active.r.push(Object.keys(style).length?[text,style]:[text]);}
 function walk(n,s={},ctx=base){
  if(n.nodeType===3){(s.resetCaret?n.textContent.replace(/\u200b/g,""):n.textContent).split(/\r\n?|\n/).forEach((p,i)=>{if(i)flush(true,ctx);append(p,s,ctx);});return;}if(n.nodeType!==1)return;const tag=n.tagName;if(tag==="BR"){flush(true,ctx);return;}if(tag==="IMG"){const id=n.getAttribute("data-cga-asset");if(id){const w=Number(n.getAttribute("width"));if(!FILE_UUID.test(id)||!Number.isInteger(w)||w<24||w>800||ctx.k!=="p")throw Error("Imagen no compatible.");flush();out.push({k:"asset",x:id,w,...(["center","right"].includes(ctx.a)?{a:ctx.a}:{})});return;}const asset=Object.keys(MAIL_ASSETS).find(k=>n.getAttribute("src")===MAIL_ASSETS[k].path);if(!asset)throw Error("Imagen no autorizada.");if(ctx.k!=="p")throw Error("Insertá la imagen fuera de una lista o cita.");flush();out.push({k:"img",x:asset,...(["center","right"].includes(ctx.a)?{a:ctx.a}:{})});return;}
  if(!["B","STRONG","I","EM","U","S","STRIKE","DEL","A","SPAN","FONT","DIV","P","BLOCKQUOTE","UL","OL","LI"].includes(tag))throw Error("Formato no compatible. Quitá el formato.");
  const next={...s},b={...ctx},style=n.style;const mark=({B:1,STRONG:1,I:2,EM:2,U:4,S:8,STRIKE:8,DEL:8})[tag];if(mark)next.m=(next.m||0)|mark;
  if(style.fontWeight){if(style.fontWeight==="bold"||Number(style.fontWeight)>=600)next.m=(next.m||0)|1;else if(style.fontWeight==="normal"||Number(style.fontWeight)<600)next.m=(next.m||0)&~1;}
  if(style.fontStyle==="italic")next.m=(next.m||0)|2;else if(style.fontStyle==="normal")next.m=(next.m||0)&~2;
  if(style.textDecorationLine.includes("underline"))next.m=(next.m||0)|4;if(style.textDecorationLine.includes("line-through"))next.m=(next.m||0)|8;
  if(tag==="A"){next.l=safeURL(n.getAttribute("href")||"");if(!next.l)throw Error("Usá enlaces HTTPS válidos.");}
  const face=n.getAttribute("face")||style.fontFamily;if(face)next.f=fontKey(face);const size=n.getAttribute("size")||style.fontSize;if(size)next.z=sizeKey(size);if(n.hasAttribute("data-cga-reset-foreground"))delete next.c;if(n.hasAttribute("data-cga-reset-background"))delete next.h;if(n.hasAttribute("data-cga-reset-caret"))next.resetCaret=true;const color=n.getAttribute("color")||style.color;if(color){/* Chromium may copy the CGA theme default into wrappers on alignment. Never serialize application theme CSS. */if(/^var\(\s*--cga-text\s*,\s*#202124\s*\)$/.test(color))delete next.c;else next.c=hexColor(color);}
  if(style.backgroundColor&&style.backgroundColor!=="transparent"&&style.backgroundColor!=="rgba(0, 0, 0, 0)")next.h=hexColor(style.backgroundColor);
  const align=n.getAttribute("align")||style.textAlign;if(align){if(!["left","center","right","justify","start"].includes(align))throw Error("Alineación no compatible.");b.a=align==="start"?"left":align;}
  if(tag==="UL"||tag==="OL"){flush();if(ctx.k==="ul"||ctx.k==="ol")throw Error("Por ahora no se admiten listas anidadas.");for(const li of n.children){if(li.tagName!=="LI")throw Error("Lista no compatible.");walk(li,next,{...b,k:tag.toLowerCase()});}return;}
  if(["DIV","P","BLOCKQUOTE","LI"].includes(tag)){flush();if(tag==="BLOCKQUOTE"){const left=parseFloat(style.marginLeft||"0");if(left>0&&style.borderStyle==="none")b.i+=Math.max(1,Math.round(left/40));else b.k="q";}
   if(style.paddingLeft&&tag!=="BLOCKQUOTE"){const p=parseFloat(style.paddingLeft);if(Number.isFinite(p)&&p>0)b.i+=Math.round(p/24);}if(b.i>4)throw Error("Máximo cuatro niveles de sangría.");
   const start=out.length;for(const child of n.childNodes){if(child.nodeType===1&&child.tagName==="BR"&&n.childNodes.length===1)continue;walk(child,next,b);}flush(out.length===start,b);return;}
  for(const child of n.childNodes)walk(child,next,b);
 }
 for(const child of root.childNodes)walk(child);flush();while(out.length&&out.at(-1).r?.length===0&&out.at(-1).k==="p")out.pop();while(out.length&&out[0].r?.length===0&&out[0].k==="p")out.shift();return out;
}
function loadV2(editor,body){const t=document.createElement("template");t.innerHTML=renderRichV2(parseRichV2(body)).html;const root=t.content.firstElementChild;for(const img of root.querySelectorAll("img")){if(img.hasAttribute("data-cga-asset")){img.removeAttribute("src");continue;}const asset=Object.values(MAIL_ASSETS).find(a=>img.getAttribute("src")==="https://christianarleo.com"+a.path);if(!asset)throw Error("Imagen no autorizada.");img.setAttribute("src",asset.path);}for(const e of root.querySelectorAll("blockquote"))e.style.removeProperty("padding-inline-start");for(const e of root.querySelectorAll("a")){if(e.style.color==="rgb(23, 94, 168)")e.style.removeProperty("color");e.style.removeProperty("text-decoration");}editor.replaceChildren(...root.childNodes);}


const iconPaths={"Adjuntar archivos":"M8 13l7-7a3 3 0 0 1 4 4L9 20a5 5 0 0 1-7-7L13 2m-7 13 9-9","Insertar imagen":"M3 3h18v18H3zM3 17l6-6 4 4 3-3 5 5M16 7h.1","Negrita":"M7 4h6a4 4 0 0 1 0 8H7m0 0h7a4 4 0 0 1 0 8H7V4","Cursiva":"M10 4h8M6 20h8M15 4 9 20","Subrayado":"M6 4v8a6 6 0 0 0 12 0V4M4 21h16","Tachado":"M6 8c0-5 12-5 12 0M3 12h18M6 16c0 5 12 5 12 0","Alineación":"M3 5h18M3 10h12M3 15h18M3 20h12","Izquierda":"M3 5h18M3 10h12M3 15h18M3 20h12","Centro":"M3 5h18M6 10h12M3 15h18M6 20h12","Derecha":"M3 5h18M9 10h12M3 15h18M9 20h12","Justificado":"M3 5h18M3 10h18M3 15h18M3 20h18","Lista con viñetas":"M8 5h13M8 12h13M8 19h13M3 5h1M3 12h1M3 19h1","Lista numerada":"M8 5h13M8 12h13M8 19h13M2 3h2v4M2 10h3l-3 4h3M2 17h3v4H2","Disminuir sangría":"M3 5h18M10 10h11M10 15h11M3 20h18M7 9l-4 3 4 3","Aumentar sangría":"M3 5h18M10 10h11M10 15h11M3 20h18M3 9l4 3-4 3","Cita":"M4 5h6v7l-4 5m8-12h6v7l-4 5M4 5v7h6M14 5v7h6","Enlace":"M10 14l4-4M8 16l-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0M16 8l1-1a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0","Quitar formato":"M4 4h16M12 4l-4 15M3 3l18 18","Deshacer":"M9 5l-6 6 6 6M3 11h11a6 6 0 0 1 6 6","Rehacer":"M15 5l6 6-6 6M21 11H10a6 6 0 0 0-6 6","Firma":"M3 21l5-1L21 7l-4-4L4 16l-1 5M14 6l4 4","Emoji":"M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20M7 14q5 6 10 0M8 9h.1M16 9h.1","Imagen de firma":"M3 3h18v18H3zM3 17l6-6 4 4 3-3 5 5M16 7h.1","Más opciones":"M12 4h.1M12 12h.1M12 20h.1"};
function mailIcon(label){const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg"),p=document.createElementNS(ns,"path");svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");svg.setAttribute("fill","none");svg.setAttribute("stroke","currentColor");svg.setAttribute("stroke-width","1.8");svg.setAttribute("stroke-linecap","round");svg.setAttribute("stroke-linejoin","round");p.setAttribute("d",iconPaths[label]);svg.append(p);return svg;}

export function attachMailFormat(body,{signatureProvider=null,sender=null,defaultRich=true,maxLength=5000,manageSignatures=null,label="Mensaje",signatureEditor=false,richVersion=1,assetLibrary=null,shareDownloads=false}={}){
 const pro=richVersion===2;
 const box=el("fieldset");box.className="cgaMailFormat"+(pro?" cgaMailPro":"");box.append(el("legend",label));
 const check=el("input"),option=el("label");check.type="checkbox";check.style.cssText="width:auto;min-height:0;margin-right:6px";check.checked=defaultRich;option.append(check,document.createTextNode("Correo con formato"));if(!signatureEditor&&!pro)box.append(option);
 const row=el("div");row.className="cgaMailToolbar";row.setAttribute("role","group");row.setAttribute("aria-label","Herramientas de formato");box.append(row);
 const editor=el("div");editor.className="cgaMailVisual";editor.contentEditable="true";editor.setAttribute("role","textbox");editor.setAttribute("aria-label",label);editor.setAttribute("aria-multiline","true");editor.setAttribute("data-placeholder",signatureEditor?"Escribí tu firma":"Escribí tu mensaje");editor.spellcheck=true;
 body.hidden=true;body.required=false;body.tabIndex=-1;body.classList.add("cgaMailSource");body.setAttribute("aria-hidden","true");
 const linkRow=el("div");linkRow.className="cgaMailLinkRow";linkRow.hidden=true;const linkInput=el("input");linkInput.type="text";linkInput.inputMode="url";linkInput.placeholder="https://";linkInput.setAttribute("aria-label","URL HTTPS");const linkApply=el("button","Aplicar enlace"),linkCancel=el("button","Cancelar enlace");linkApply.type=linkCancel.type="button";const linkText=el("input");linkText.type="text";linkText.setAttribute("aria-label","Texto para mostrar");linkText.maxLength=1000;const linkLabel=el("label","Enlace");linkLabel.append(linkInput);if(pro){const textLabel=el("label","Texto para mostrar");textLabel.append(linkText);linkRow.append(textLabel,linkLabel,linkApply,linkCancel);}else linkRow.append(linkInput,linkApply,linkCancel);box.append(linkRow,editor);
 const sigView=el("div");sigView.className="cgaMailSignaturePreview";sigView.hidden=true;sigView.setAttribute("aria-label","Firma seleccionada");const status=el("p");status.className="cgaMailFormatStatus";status.setAttribute("role","status");box.append(sigView,status);
 const actions=el("div");actions.className="cgaMailActions";if(pro)box.append(row,actions);const fileList=el("div");fileList.className="cgaMailFileList";fileList.hidden=true;if(pro&&assetLibrary&&!signatureEditor)box.append(fileList);let attachmentIds=[],fileBusy=false,editorGeneration=0;
 let signatures=[],choice=null,locked=false,range=null,invalid="",source="";const commands=[];const menus=[];const toggles=[];let alignmentMenu=null,linkMenu=null,plainToggle=null,restoreSignature=null;
 function capture(){const s=window.getSelection();if(s.rangeCount&&editor.contains(s.anchorNode)&&editor.contains(s.focusNode)){range=s.getRangeAt(0).cloneRange();for(const [b,cmd] of toggles)b.setAttribute("aria-pressed",String(document.queryCommandState(cmd)));if(alignmentMenu){const active=[["justifyCenter","Centro"],["justifyRight","Derecha"],["justifyFull","Justificado"]].find(([cmd])=>document.queryCommandState(cmd))?.[1]||"Izquierda";alignmentMenu.toggle.replaceChildren(mailIcon(active));for(const b of alignmentMenu.panel.querySelectorAll("button"))b.setAttribute("aria-pressed",String(b.getAttribute("aria-label")===active));}}}
 function restore(){const saved=range?.cloneRange();editor.focus();const s=window.getSelection();if(saved&&editor.contains(saved.commonAncestorContainer)){s.removeAllRanges();s.addRange(saved);}else{const r=document.createRange();r.selectNodeContents(editor);r.collapse(false);s.removeAllRanges();s.addRange(r);}}
 function selected(){return signatures.find(x=>x.id===choice?.value);}
 function signatureText(value){return value.startsWith(PREFIX_V2)?sentText(value):renderMail(value).text;}
 function loadSignature(target,value){if(value.startsWith(PREFIX_V2))loadV2(target,value);else load(target,value);hydrate(target);}
 function hydrate(target){for(const image of target.querySelectorAll("img[data-cga-asset]")){if(!assetLibrary){image.alt="Imagen privada no disponible";continue;}const id=image.dataset.cgaAsset;assetLibrary.preview(id).then(url=>{if(target.contains(image)&&image.dataset.cgaAsset===id){image.src=url;image.alt="Imagen insertada";}}).catch(()=>{image.alt="Imagen no disponible: revisá la biblioteca";});}}
 function combined(s){const sig=selected();return s+(sig?(s?"\n\n":"")+(pro&&!check.checked?signatureText(sig.body):sig.body):"");}
 function richPayload(includeSignature=false){const b=richBlocks(editor);const hasContent=b.some(x=>x.k==="asset"||x.r?.some(r=>r[0].trim()));if(!hasContent&&!includeSignature)return "";if(includeSignature&&selected())b.push(...(hasContent?[{k:"p",r:[]}]:[]),...(selected().body.startsWith(PREFIX_V2)?parseRichV2(selected().body).b:richBlocks(sigView)));if(!b.some(x=>x.k==="asset"||x.r?.some(r=>r[0].trim())))return "";return outgoingRichV2({v:2,b});}
 function update(){try{source=pro&&check.checked?richPayload():serialize(editor,check.checked);if(pro&&check.checked&&source)richPayload(true);if(source.length>maxLength||((!pro||!check.checked)&&!signatureEditor&&combined(source).length+(check.checked?14:0)>5000))throw Error("El mensaje o la firma excede el límite.");invalid="";body.value=source;}catch(e){invalid=e.message==="invalid_rich_v2"?"El formato o el mensaje supera el límite de 5000 caracteres.":e.message||"Revisá el formato.";}status.textContent=invalid;if(editor.getAttribute("aria-invalid")!==String(Boolean(invalid)))editor.setAttribute("aria-invalid",String(Boolean(invalid)));}
 function getSource(){if(fileBusy)throw Error("Carga de archivos en curso.");update();if(invalid)throw Error(invalid);return source;}
 function fromBody(){editorGeneration++;range=null;box.dispatchEvent(new Event("cga-image-tools-reset"));if(pro&&check.checked&&body.value.startsWith(PREFIX_V2))loadV2(editor,body.value);else if(check.checked)load(editor,body.value);else editor.textContent=body.value;hydrate(editor);update();}
 function resetColor(property){
  if(locked||!pro||!check.checked)return;
  restore();const selection=window.getSelection();if(!selection.rangeCount)return;const chosen=selection.getRangeAt(0).cloneRange();if(!editor.contains(chosen.commonAncestorContainer))return;
  const marker=property==="foreground"?"data-cga-reset-foreground":"data-cga-reset-background";
  if(chosen.collapsed){
   const span=el("span","\u200b");span.setAttribute(marker,"");span.setAttribute("data-cga-reset-caret","");chosen.insertNode(span);
   const caret=document.createRange();caret.setStart(span.firstChild,1);caret.collapse(true);selection.removeAllRanges();selection.addRange(caret);
  }else{
   const selected=[];const walker=document.createTreeWalker(editor,NodeFilter.SHOW_TEXT);
   for(let text=walker.nextNode();text;text=walker.nextNode()){
    if(!chosen.intersectsNode(text))continue;
    const start=text===chosen.startContainer?chosen.startOffset:0,end=text===chosen.endContainer?chosen.endOffset:text.length;
    if(end>start)selected.push({text,start,end});
   }
   if(!selected.length)return;
   let first=null,last=null;
   for(const {text,start,end} of selected){if(end<text.length)text.splitText(end);const part=start?text.splitText(start):text;const span=el("span");span.setAttribute(marker,"");part.parentNode.insertBefore(span,part);span.append(part);first??=part;last=part;}
   const updated=document.createRange();updated.setStart(first,0);updated.setEnd(last,last.length);selection.removeAllRanges();selection.addRange(updated);
  }
  capture();update();changedFiles();
 }
 function command(name,arg){if(locked||(!check.checked&&!["undo","redo"].includes(name)))return;restore();document.execCommand(name,false,arg??null);capture();update();}
 function button(label,text,fn,richOnly=true,parent=row){const b=el("button",text);if(pro&&Object.hasOwn(iconPaths,label)){b.replaceChildren(mailIcon(label));b.classList.add("cgaMailIcon");}b.type="button";b.title=label;b.setAttribute("aria-label",label);b.addEventListener("pointerdown",e=>{capture();e.preventDefault();});b.onclick=()=>{if(!locked)fn();};parent.append(b);if(richOnly)commands.push(b);return b;}
 function dropdown(label,items,onSelect){
 const select=el("select");select.setAttribute("aria-label",label);select.title=label;select.append(new Option(label,""),...Object.entries(items).map(([v,t])=>new Option(t,v)));
 select.addEventListener("pointerdown",capture);select.addEventListener("change",()=>{const v=select.value;select.value="";if(v&&!locked)onSelect(v);});row.append(select);commands.push(select);return select;
 }
 function popup(label,glyph,parent,build,richOnly=true){
 const large=pro&&["Adjuntar archivos","Insertar imagen","Enlace"].includes(label);
 const panel=el(large?"dialog":"div");panel.className=large?"cgaResourcePicker":"cgaMailPopup";panel.hidden=true;if(!large)panel.setAttribute("role","group");panel.setAttribute("aria-label",label);const native=!large&&typeof panel.showPopover==="function";if(native)panel.setAttribute("popover","manual");
 if(large){const head=el("header"),title=el("h2",label),dismiss=el("button","×");head.className="cgaPickerHeader";dismiss.type="button";dismiss.setAttribute("aria-label","Cerrar selector");dismiss.dataset.cgaIconOnly="close";dismiss.onclick=()=>close();head.append(title,dismiss);panel.append(head);}
 const wrap=el("div");wrap.className="cgaMailPopupWrap";parent.append(wrap);
 function close(){if(large&&panel.open)panel.close();if(native&&panel.matches(":popover-open"))panel.hidePopover();panel.hidden=true;toggle.setAttribute("aria-expanded","false");}
 function place(){
  const vw=document.documentElement.clientWidth,vh=window.innerHeight,margin=8,rect=toggle.getBoundingClientRect();
  const width=Math.min(panel.classList.contains("cgaMailPalettes")?480:280,vw-2*margin);
  Object.assign(panel.style,{position:"fixed",inset:"auto",margin:"0",width:width+"px",maxWidth:width+"px",maxHeight:Math.min(420,vh-2*margin)+"px",left:Math.max(margin,Math.min(rect.left,vw-width-margin))+"px",top:margin+"px"});
  const h=panel.getBoundingClientRect().height,above=rect.top-h-margin,below=rect.bottom+margin;
  panel.style.top=Math.max(margin,Math.min(above>=margin?above:below+h<=vh-margin?below:(vh-h)/2,vh-h-margin))+"px";
 }
 const toggle=button(label,glyph,()=>{capture();if(!panel.hidden){close();return;}for(const m of menus)m.close();panel.hidden=false;if(large){panel.showModal();}else{if(native)panel.showPopover();place();}toggle.setAttribute("aria-expanded","true");},richOnly,wrap);toggle.setAttribute("aria-expanded","false");if(large){toggle.setAttribute("aria-haspopup","dialog");panel.addEventListener("cancel",e=>{e.preventDefault();close();toggle.focus();});}wrap.append(panel);
 menus.push({panel,toggle,close});panel.addEventListener("keydown",e=>{if(e.key==="Escape"){e.preventDefault();e.stopPropagation();close();toggle.focus();}});build(panel,close);return {panel,toggle,close};
 }

 if(pro){
  box.addEventListener("keydown",e=>{if(e.key!=="Escape")return;const menu=menus.find(m=>!m.panel.hidden);if(menu){e.preventDefault();e.stopPropagation();menu.close();menu.toggle.focus();}});box.addEventListener("pointerdown",e=>{for(const m of menus)if(!m.panel.hidden&&!m.panel.contains(e.target)&&!m.toggle.contains(e.target))m.close();});
  const f=dropdown("Tipografía",fonts,k=>command("fontName",MAIL_FONTS[k]));for(const o of f.options)if(o.value)o.style.fontFamily=MAIL_FONTS[o.value];
  dropdown("Tamaño",sizes,k=>command("fontSize",sizeCodes[k]));
 }
 button("Negrita","B",()=>command("bold")).style.fontWeight="700";button("Cursiva","I",()=>command("italic")).style.fontStyle="italic";button("Subrayado","U",()=>command("underline")).style.textDecoration="underline";
 if(pro){
 button("Tachado","S",()=>command("strikeThrough")).style.textDecoration="line-through";
 popup("Colores","A ▾",row,(panel,close)=>{panel.classList.add("cgaMailPalettes");for(const [label,cmd] of [["Color de texto","foreColor"],["Color de fondo","hiliteColor"]]){const section=el("div");section.append(el("strong",label));button(cmd==="foreColor"?"Automático":"Sin color",cmd==="foreColor"?"Automático":"Sin color",()=>{close();resetColor(cmd==="foreColor"?"foreground":"background");},true,section);const grid=el("div");grid.className="cgaMailSwatches";for(const color of palette){const sw=button(label+" "+color,"",()=>{close();command(cmd,color);},true,grid);sw.className="cgaMailSwatch";sw.style.backgroundColor=color;}section.append(grid);panel.append(section);}});
 alignmentMenu=popup("Alineación","",row,(panel,close)=>{panel.classList.add("cgaMailAlignMenu");for(const [cmd,label] of [["justifyLeft","Izquierda"],["justifyCenter","Centro"],["justifyRight","Derecha"],["justifyFull","Justificado"]])button(label,"",()=>{close();command(cmd);},true,panel);});
 }
 button("Lista con viñetas",pro?"☷":"• Lista",()=>command("insertUnorderedList"));button("Lista numerada",pro?"≡":"1. Lista",()=>command("insertOrderedList"));
 if(pro){button("Disminuir sangría","⇤",()=>command("outdent"));button("Aumentar sangría","⇥",()=>command("indent"));button("Cita","❞",()=>command("formatBlock","blockquote"));}

 function shareAction(panel,close){
  const cloudflare=shareDownloads==="cloudflare";
  const label="Crear enlace de descarga (PDF propio)";
  const target=cloudflare?"https://compartir.christianarleo.com/admin/share/":"/admin/share/";
  if(!cloudflare||!assetLibrary?.sharePDF||!assetLibrary?.listAttachments)button(label,label,()=>{close();window.open(target,"_blank","noopener,noreferrer");},false,panel);
  if(assetLibrary?.sharePDF&&assetLibrary?.listAttachments){
   const search=el("input");search.type="search";search.placeholder="Buscar PDF de mi biblioteca…";search.setAttribute("aria-label","Buscar PDF para compartir");
   const results=el("div");results.className="cgaPickerList";let rows=[],shareRevision=0;const activeShare=version=>version===shareRevision&&panel.open&&!panel.hidden&&panel.isConnected&&box.isConnected&&!locked;
   function render(){results.replaceChildren();const query=search.value.trim().toLowerCase();const found=rows.filter(x=>canShare(x)&&[x.name,x.library_title].some(s=>String(s||"").toLowerCase().includes(query)));
    if(!found.length)results.textContent="No hay PDF disponibles.";
    for(const item of found){const name=item.library_title||item.name;button("Compartir "+name,name,async()=>{
     if(fileBusy||locked)return;
     const generation=editorGeneration,version=shareRevision;busyFiles(true);
     try{await issueCatalogLink({row:item,service:assetLibrary,stillCurrent:()=>activeShare(version)&&generation===editorGeneration,onIssued:result=>{close();const url=typeof result==="string"?result:result?.url;if(url&&safeURL(url)){restore();const a=el("a",name);a.href=url;document.execCommand("insertHTML",false,a.outerHTML);capture();update();changedFiles();}status.textContent="Enlace creado e insertado. No se envió ningún correo."; }});}
     catch(e){reportFile(e);}finally{busyFiles(false);}
    },false,results);}
   }
   search.oninput=render;panel.append(el("h3","Generar enlace desde mi biblioteca"),search,results);
   const existing=el("div");existing.className="cgaPickerList";panel.append(el("h3","Reutilizar enlace público existente"),existing);
   async function refreshExisting(version){existing.textContent="Consultando enlaces…";if(!assetLibrary.listShares){existing.textContent="Listado no disponible.";return;}try{const {items}=await assetLibrary.listShares();if(!activeShare(version))return;existing.replaceChildren();const byId=new Map(rows.map(r=>[r.id,r]));for(const grant of items){const url=reusablePublicLink(grant),row=byId.get(grant.file_id);if(!url||!row||!canShare(row))continue;const label=row.library_title||row.name;button("Reutilizar "+label+" "+grant.slug,label+" · "+grant.slug,()=>{if(locked||fileBusy||panel.hidden)return;close();restore();const a=el("a",label);a.href=url;document.execCommand("insertHTML",false,a.outerHTML);capture();update();changedFiles();},false,existing);}if(!existing.childNodes.length)existing.textContent="No hay enlaces públicos reutilizables. Los privados y protegidos requieren sus credenciales originales.";}catch{existing.textContent="No se pudo consultar los enlaces existentes.";}}
   const refresh=async()=>{const version=++shareRevision;rows=[];results.textContent="Consultando biblioteca…";existing.textContent="Consultando enlaces…";try{const loaded=await (assetLibrary.listShareable?assetLibrary.listShareable():assetLibrary.listAttachments());if(activeShare(version)){rows=loaded;render();void refreshExisting(version);}}catch(e){if(activeShare(version))results.textContent=e.message;}};
   button("Actualizar PDF disponibles","Actualizar PDF disponibles",refresh,false,panel);panel.refreshShare=refresh;
  }
 }
 if(pro){linkMenu=popup("Enlace","",actions,(panel,close)=>{panel.classList.add("cgaMailLinkPopup");panel.append(linkRow);linkRow.hidden=false;if(shareDownloads&&!signatureEditor)shareAction(panel,close);});linkMenu.toggle.addEventListener("click",()=>{if(!linkMenu.panel.hidden){linkText.value=range?.toString()||"";linkInput.value="https://";linkInput.focus();void linkMenu.panel.refreshShare?.();}});}else button("Enlace","Enlace",()=>{capture();linkRow.hidden=false;linkInput.value="https://";linkInput.focus();},true,row);
 button("Quitar formato",pro?"Tx":"Quitar formato",()=>{restore();document.execCommand("removeFormat");document.execCommand("unlink");capture();update();});
 button("Deshacer",pro?"↶":"Deshacer",()=>{restore();document.execCommand("undo");capture();update();},false);button("Rehacer",pro?"↷":"Rehacer",()=>{restore();document.execCommand("redo");capture();update();},false);

 function reportFile(error){status.textContent=error?.message||"No se pudo gestionar el archivo.";}
 function busyFiles(value){fileBusy=value;box.setAttribute("aria-busy",String(value));if(value)status.textContent="Cargando archivo…";}
 function changedFiles(){box.dispatchEvent(new Event("change",{bubbles:true}));}
 function attachmentList(){fileList.replaceChildren();fileList.hidden=!attachmentIds.length;
  for(const id of attachmentIds){const item=el("div");item.className="cgaMailFileChip";const label=el("span","Consultando archivo…");const remove=el("button","×");remove.type="button";remove.setAttribute("aria-label","Quitar adjunto");remove.dataset.cgaIconOnly="close";remove.onclick=()=>{if(locked||fileBusy)return;attachmentIds=attachmentIds.filter(x=>x!==id);attachmentList();changedFiles();};item.append(label,remove);fileList.append(item);assetLibrary.get(id).then(x=>{if(item.isConnected)label.textContent=(x.library_title||x.name)+" · "+Math.ceil(x.size/1024)+" KB"+(fileUsageAllowed(x)?"":" · "+({pending:"En cuarentena",infected:"Bloqueado",error:"Error de análisis"}[x.scan_status]||"Sin verificar"));}).catch(()=>{label.textContent="Archivo no disponible";});}
 }
 async function addFiles(files){if(fileBusy||locked)return;const generation=editorGeneration,current=()=>box.isConnected&&box.closest("dialog")?.open!==false&&!locked&&generation===editorGeneration;busyFiles(true);try{if(attachmentIds.length+files.length>FILE_COUNT)throw Error("Máximo 8 archivos por correo.");let size=0;for(const id of attachmentIds)size+=(await assetLibrary.get(id)).size;if(size+files.reduce((n,f)=>n+f.size,0)>FILE_TOTAL)throw Error("Máximo 10 MiB por correo.");for(const file of files){if(!current())return;const x=await assetLibrary.upload(file,false);if(!current())return;if(attachmentIds.includes(x.id))throw Error("El archivo ya está adjunto.");attachmentIds.push(x.id);attachmentList();changedFiles();}status.textContent="";}catch(e){reportFile(e);}finally{busyFiles(false);}}
 async function addExisting(ids,close,stillOpen=()=>true){if(fileBusy||locked)return;const generation=editorGeneration;busyFiles(true);try{
  const requested=[...new Set(Array.isArray(ids)?ids:[ids])];if(!requested.length)return;
  if(requested.some(id=>attachmentIds.includes(id)))throw Error("Un archivo ya está adjunto.");
  if(attachmentIds.length+requested.length>FILE_COUNT)throw Error("Máximo 8 archivos por correo.");
  const selectedRows=[],keys=new Set();let size=0;for(const id of attachmentIds){const row=await assetLibrary.get(id);size+=row.size;keys.add(resourceKey(row));}
  for(const id of requested){const row=await assetLibrary.selectAttachment(id);if(row.id!==id)throw Error("Archivo no disponible.");const key=resourceKey(row);if(keys.has(key))throw Error("El contenido de un archivo ya está adjunto.");keys.add(key);selectedRows.push(row);size+=row.size;}
  if(size>FILE_TOTAL)throw Error("Máximo 10 MiB por correo.");
  if(!box.isConnected||box.closest("dialog")?.open===false||generation!==editorGeneration||locked||!stillOpen())return;
  attachmentIds.push(...selectedRows.map(row=>row.id));attachmentList();changedFiles();close();status.textContent="";
 }catch(e){reportFile(e);throw e;}finally{busyFiles(false);}}
 function attachmentPicker(panel,close){
  const search=el("input");search.type="search";search.placeholder="Buscar documento…";search.setAttribute("aria-label","Buscar documento adjunto");
  const views=el("div");views.className="cgaPickerTabs";
  const all=el("button","Mi biblioteca"),old=el("button","Otros archivos"),fav=el("button","Favoritos"),recent=el("button","Recientes");
  for(const b of [all,old,fav,recent])b.type="button";views.append(all,old,fav,recent);
  const filters=el("div");filters.className="cgaPickerTabs";const type=el("select"),sort=el("select"),tag=el("select");
  type.setAttribute("aria-label","Tipo de archivo");sort.setAttribute("aria-label","Ordenar documentos");tag.setAttribute("aria-label","Filtrar por etiqueta");
  for(const [v,t] of [["","Todos los formatos"],["application/pdf","PDF"],["image","Imágenes"],["text/plain","Texto"],["application/zip","ZIP"]])type.append(new Option(t,v));
  for(const [v,t] of [["recent","Más recientes"],["name","Nombre"],["size","Mayor tamaño"]])sort.append(new Option(t,v));
  filters.append(type,sort,tag);
  const layout=el("div");layout.className="cgaPickerLayout";layout.setAttribute("role","group");layout.setAttribute("aria-label","Vista de documentos");
  const listView=el("button","Lista"),gridView=el("button","Cuadrícula");for(const b of [listView,gridView])b.type="button";layout.append(listView,gridView);
  const list=el("div");list.className="cgaPickerList";const foot=el("div");foot.className="cgaPickerFooter";
  const count=el("span","0 seleccionados"),error=el("p");error.setAttribute("role","status");const apply=el("button","Adjuntar selección");apply.type="button";apply.className="cgaPickerPrimary";foot.append(count,apply);
  let rows=[],preferences=new Map(),view="library",presentation="list",editing=null,tagSaving=false;const selected=new Set();
  function updateTags(){const current=tag.value;tag.replaceChildren(new Option("Todas las etiquetas",""));const values=[...new Set([...preferences.values()].flatMap(p=>Array.isArray(p.tags)?p.tags:[]))].sort((a,b)=>a.localeCompare(b,"es"));for(const value of values)tag.append(new Option(value,value));tag.value=values.includes(current)?current:"";}
  function updateSelection(){count.textContent=selected.size+" seleccionados";apply.disabled=!selected.size||fileBusy;}
  async function previewPDF(item){if(!assetLibrary.previewPDF||!canPreviewPDF(item))return;busyFiles(true);try{const blob=await assetLibrary.previewPDF(item.id);if(locked||panel.hidden)return;const url=URL.createObjectURL(blob),dialog=el("dialog"),heading=el("h2",item.library_title||item.name),frame=el("iframe"),closePreview=el("button","Cerrar");dialog.className="cgaPdfPreviewDialog";dialog.setAttribute("aria-label","Vista previa PDF");frame.title="Vista previa de "+(item.library_title||item.name);frame.src=url;frame.referrerPolicy="no-referrer";closePreview.type="button";closePreview.onclick=()=>dialog.close();dialog.append(heading,frame,closePreview);document.body.append(dialog);dialog.addEventListener("close",()=>{URL.revokeObjectURL(url);dialog.remove();},{once:true});dialog.showModal();try{const saved=await assetLibrary.markRecent?.(item.id);if(saved)preferences.set(item.id,saved);updateTags();}catch{}}catch(e){error.textContent=e.message||"No se pudo abrir la vista previa.";}finally{busyFiles(false);}}
  function render(){
   for(const [b,v] of [[all,"library"],[old,"other"],[fav,"favorites"],[recent,"recent"]])b.setAttribute("aria-pressed",String(view===v));
   list.dataset.presentation=presentation;listView.setAttribute("aria-pressed",String(presentation==="list"));gridView.setAttribute("aria-pressed",String(presentation==="grid"));
   list.replaceChildren();const found=visibleResources(rows,{view,query:search.value,type:type.value,sort:sort.value,preferences,tag:tag.value});
   if(!found.length)list.append(el("p","No hay documentos disponibles en esta vista."));
   for(const item of found){
    const line=el("div");line.className="cgaPickerRow";
    const choice=el("label");choice.className="cgaPickerChoice";const check=el("input");check.type="checkbox";check.checked=selected.has(item.id)||attachmentIds.includes(item.id);check.disabled=attachmentIds.some(id=>id===item.id||rows.some(r=>r.id===id&&resourceKey(r)===resourceKey(item)));if(check.disabled)check.checked=true;
    const info=el("span"),name=el("strong",item.library_title||item.name),meta=el("small",item.mime+" · "+Math.ceil(item.size/1024)+" KiB"+(attachmentIds.includes(item.id)?" · Ya adjunto":""));
    info.append(name,meta);if(item.library_title&&item.library_title!==item.name)info.append(el("small",item.name));
    const pref=preferences.get(item.id)||{favorite:false,tags:[]};if(pref.tags?.length)info.append(el("small",pref.tags.join(" · ")));
    choice.append(check,info);line.append(choice);
    const actions=el("div");actions.className="cgaPickerActions";
    if(assetLibrary.setFavorite){const star=el("button",pref.favorite?"★":"☆");star.type="button";star.className="cgaPickerStar";star.dataset.cgaIconOnly="star";star.title=pref.favorite?"Quitar de favoritos":"Agregar a favoritos";star.setAttribute("aria-label",star.title);star.setAttribute("aria-pressed",String(pref.favorite===true));star.onclick=async()=>{if(fileBusy||locked)return;try{const saved=await assetLibrary.setFavorite(item.id,!pref.favorite);preferences.set(item.id,saved);updateTags();render();}catch(e){error.textContent=e.message;}};actions.append(star);}
    if(assetLibrary.previewPDF&&canPreviewPDF(item)){const preview=el("button","Vista previa");preview.type="button";preview.onclick=()=>void previewPDF(item);actions.append(preview);}
    if(assetLibrary.setTags){
     const edit=el("button",editing===item.id?"Cerrar etiquetas":"Etiquetas");edit.type="button";edit.setAttribute("aria-label","Editar etiquetas de "+(item.library_title||item.name));edit.setAttribute("aria-expanded",String(editing===item.id));
     edit.onclick=()=>{if(tagSaving||fileBusy||locked)return;editing=editing===item.id?null:item.id;render();if(editing)list.querySelector(".cgaPickerTagInput")?.focus();else [...list.querySelectorAll(".cgaPickerTagEdit")].find(x=>x.dataset.fileId===item.id)?.focus();};edit.className="cgaPickerTagEdit";edit.dataset.fileId=item.id;actions.append(edit);
    }
    line.append(actions);
    if(editing===item.id&&assetLibrary.setTags){
     const editor=el("div");editor.className="cgaPickerTagEditor";const field=el("input");field.type="text";field.className="cgaPickerTagInput";field.setAttribute("aria-label","Etiquetas del documento");field.placeholder="Ej.: Marketing, Propuestas";field.value=(pref.tags||[]).join(", ");field.maxLength=270;const hint=el("small","Hasta 8 etiquetas separadas por comas.");
     const save=el("button","Guardar etiquetas"),cancel=el("button","Cancelar edición");save.type=cancel.type="button";
     const focusEdit=()=>[...list.querySelectorAll(".cgaPickerTagEdit")].find(x=>x.dataset.fileId===item.id)?.focus();
     cancel.onclick=()=>{if(tagSaving)return;editing=null;render();focusEdit();};
     save.onclick=async()=>{if(tagSaving||fileBusy||locked||panel.hidden)return;tagSaving=true;save.disabled=cancel.disabled=true;try{
      const tags=normalizeFileTags(field.value);const saved=await assetLibrary.setTags(item.id,tags);if(panel.hidden||!panel.isConnected)return;preferences.set(item.id,saved);editing=null;error.textContent="Etiquetas guardadas.";updateTags();render();focusEdit();
     }catch(e){if(!panel.hidden)error.textContent=e.message||"No se pudieron guardar las etiquetas.";}finally{tagSaving=false;save.disabled=cancel.disabled=false;}};
     field.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();save.click();}};
     editor.append(field,hint,save,cancel);line.append(editor);
    }
    check.onchange=()=>{if(check.checked){if(selected.size+attachmentIds.length>=FILE_COUNT){check.checked=false;error.textContent="Máximo 8 archivos por correo.";return;}for(const id of selected){const otherRow=rows.find(r=>r.id===id);if(otherRow&&resourceKey(otherRow)===resourceKey(item)){check.checked=false;error.textContent="El mismo archivo ya está seleccionado.";return;}}selected.add(item.id);}else selected.delete(item.id);error.textContent="";updateSelection();};
    list.append(line);
   }
   updateSelection();
  }
  listView.onclick=()=>{if(tagSaving)return;presentation="list";editing=null;render();};gridView.onclick=()=>{if(tagSaving)return;presentation="grid";editing=null;render();};
  all.onclick=()=>{if(tagSaving)return;view="library";editing=null;render();};old.onclick=()=>{if(tagSaving)return;view="other";editing=null;render();};fav.onclick=()=>{if(tagSaving)return;view="favorites";editing=null;render();};recent.onclick=()=>{if(tagSaving)return;view="recent";editing=null;render();};
  search.oninput=type.onchange=sort.onchange=tag.onchange=()=>{if(tagSaving)return;editing=null;render();};
  const refresh=async()=>{view="library";editing=null;selected.clear();search.value="";type.value="";sort.value="recent";tag.value="";error.textContent="";list.textContent="Consultando biblioteca…";updateSelection();try{rows=await assetLibrary.listAttachments();preferences=new Map();if(typeof assetLibrary.listFilePreferences==="function"){try{const prefs=await assetLibrary.listFilePreferences();preferences=prefs instanceof Map?prefs:new Map();}catch{error.textContent="Favoritos y etiquetas no disponibles; podés adjuntar igualmente.";}}updateTags();if(!panel.hidden)render();}catch(e){list.textContent=e.message||"Biblioteca no disponible.";preferences=new Map();}};
  apply.onclick=async()=>{if(!selected.size||fileBusy||locked)return;apply.disabled=true;const ids=[...selected];try{await addExisting(ids,close,()=>panel.open&&!panel.hidden);for(const id of ids){try{const saved=await assetLibrary.markRecent?.(id);if(saved)preferences.set(id,saved);}catch{}}updateTags();}catch(e){error.textContent=e.message;}finally{updateSelection();}};
  panel.append(views,search,filters,layout,list,error,foot);panel.refreshAttachments=refresh;
 }
  async function insertAsset(row,close,generation=editorGeneration,stillCurrent=()=>true){if(!IMAGE_TYPES.includes(row.mime))throw Error("Seleccioná una imagen.");if(row.library_archived||row.library_expires_at!=null)throw Error("Imagen archivada o temporal: no puede insertarse.");if(row.scan_status==="clean"&&(!row.sha||row.scan_sha!==row.sha))throw Error("La imagen no coincide con la verificación de seguridad.");if(row.scan_status!=="clean"){const state=row.scan_status;throw Error(state==="pending"?"Imagen guardada en cuarentena. Actualizá la biblioteca cuando termine el análisis.":state==="infected"?"Imagen bloqueada por antivirus.":"No se pudo verificar la imagen; no puede insertarse.");}const url=await assetLibrary.preview(row.id);if(!stillCurrent()||!box.isConnected||box.closest("dialog")?.open===false||generation!==editorGeneration||locked||!check.checked)return false;close();restore();const img=el("img");img.dataset.cgaAsset=row.id;img.setAttribute("width","320");img.style.width="320px";img.alt="Imagen insertada";img.src=url;const wrap=el("div");wrap.append(img);document.execCommand("insertHTML",false,wrap.outerHTML+"<div><br></div>");capture();update();changedFiles();return true;}
 if(pro&&assetLibrary){
  if(!signatureEditor){const input=el("input");input.type="file";input.multiple=true;input.accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.txt,.zip,.docx,.xlsx,.pptx";input.setAttribute("aria-label","Elegir archivos adjuntos");input.hidden=true;box.append(input);if(shareDownloads){const attachMenu=popup("Adjuntar archivos","",actions,(panel,close)=>{button("Adjuntar archivo tradicional","Subir desde mi PC",()=>{close();if(!fileBusy)input.click();},false,panel);panel.append(el("small","Los adjuntos tradicionales requieren verificación de seguridad."));if(assetLibrary.listAttachments&&assetLibrary.selectAttachment)attachmentPicker(panel,close);},false);attachMenu.toggle.addEventListener("click",()=>{if(!attachMenu.panel.hidden){void attachMenu.panel.refreshAttachments?.();}});}else if(assetLibrary.listAttachments&&assetLibrary.selectAttachment){const attachMenu=popup("Adjuntar archivos","",actions,(panel,close)=>{button("Adjuntar archivo tradicional","Subir desde mi PC",()=>{close();if(!fileBusy)input.click();},false,panel);attachmentPicker(panel,close);},false);attachMenu.toggle.addEventListener("click",()=>{if(!attachMenu.panel.hidden)void attachMenu.panel.refreshAttachments();});}else button("Adjuntar archivos","",()=>{if(!fileBusy)input.click();},false,actions);input.onchange=()=>{const files=Array.from(input.files);input.value="";if(files.length)void addFiles(files);};actions.addEventListener("dragover",e=>{if(e.dataTransfer.types.includes("Files"))e.preventDefault();});actions.addEventListener("drop",e=>{e.preventDefault();if(!locked)void addFiles(Array.from(e.dataTransfer.files));});}
  let gallery=null;
  gallery=popup("Insertar imagen","",actions,(panel,close)=>{
   const intro=el("small","Imágenes privadas reutilizables · máximo 5 MiB por archivo"),picker=el("input"),search=el("input"),list=el("div"),status=el("p"),views=el("div"),filters=el("div"),layout=el("div"),tag=el("select"),sort=el("select");
   picker.type="file";picker.accept=".png,.jpg,.jpeg,.webp,.gif";picker.setAttribute("aria-label","Cargar imagen");search.type="search";search.placeholder="Buscar imagen…";search.setAttribute("aria-label","Buscar imagen");list.className="cgaPickerGallery";status.setAttribute("role","status");views.className="cgaPickerTabs";filters.className="cgaPickerTabs";layout.className="cgaPickerLayout";layout.setAttribute("role","group");layout.setAttribute("aria-label","Vista de imágenes");
   tag.setAttribute("aria-label","Filtrar imágenes por etiqueta");sort.setAttribute("aria-label","Ordenar imágenes");
   for(const [v,t] of [["recent","Más recientes"],["name","Nombre"],["size","Mayor tamaño"]])sort.append(new Option(t,v));
   let rows=[],preferences=new Map(),view="all",presentation="grid",editing=null,revision=0,mutation=null,prefsReady=false;
   const active=version=>version===revision&&panel.open&&!panel.hidden&&panel.isConnected&&box.isConnected&&!locked&&check.checked;
   const tabs=[["all","Todas las imágenes"],["favorites","Favoritos"],["recent","Recientes"]].map(([key,label])=>{const b=el("button",label);b.type="button";b.onclick=()=>{if(mutation||fileBusy||!active(revision))return;view=key;editing=null;render();};views.append(b);return [key,b];});
   const layouts=[["list","Lista"],["grid","Cuadrícula"]].map(([key,label])=>{const b=el("button",label);b.type="button";b.onclick=()=>{if(mutation||fileBusy||!active(revision))return;presentation=key;editing=null;render();};layout.append(b);return [key,b];});
   filters.append(tag,sort);
   function updateTags(){const selected=tag.value,ids=new Set(rows.map(r=>r.id));const values=[...new Set([...preferences.entries()].filter(([id])=>ids.has(id)).flatMap(([,p])=>Array.isArray(p.tags)?p.tags:[]))].sort((a,b)=>a.localeCompare(b,"es"));tag.replaceChildren(new Option("Todas las etiquetas",""),...values.map(t=>new Option(t,t)));tag.value=values.includes(selected)?selected:"";tag.disabled=!prefsReady;}
   function focusEdit(id){[...list.querySelectorAll(".cgaPickerTagEdit")].find(x=>x.dataset.fileId===id)?.focus();}
   async function writePreference(id,operation,success,focus){
    if(mutation||fileBusy||!prefsReady||!active(revision))return;const version=revision;
    const task=Promise.resolve().then(operation);mutation=task;
    for(const button of list.querySelectorAll("button"))button.disabled=true;
    try{const saved=await task;if(!active(version))return;preferences.set(id,saved);editing=null;status.textContent=success;updateTags();}
    catch(e){if(active(version))status.textContent=e.message||"No se pudieron guardar las preferencias.";}
    finally{if(mutation===task)mutation=null;if(active(version)){render();focus?.();}}
   }
   function render(){
    if(!active(revision))return;const version=revision;
    for(const [key,b] of tabs){b.setAttribute("aria-pressed",String(view===key));b.disabled=!prefsReady&&key!=="all";}
    for(const [key,b] of layouts)b.setAttribute("aria-pressed",String(presentation===key));
    list.dataset.presentation=presentation;list.replaceChildren();const found=visibleResources(rows,{view,query:search.value,type:"image",sort:sort.value,preferences,tag:tag.value});list.dataset.state=found.length?"ready":"empty";
    if(!found.length)list.append(el("p","No hay imágenes disponibles en esta vista."));
    for(const [index,item] of found.entries()){
     const card=el("article"),title=el("strong",item.library_title||item.name),thumb=el("div","Vista previa"),info=el("div"),actions=el("div");
     card.className="cgaPickerImage";card.dataset.fileId=item.id;thumb.className="cgaPickerThumb";info.className="cgaPickerImageInfo";actions.className="cgaPickerActions";
     const pref=preferences.get(item.id)||{favorite:false,tags:[]},clean=item.scan_status==="clean"&&typeof item.sha==="string"&&item.sha.length>0&&item.scan_sha===item.sha;
     info.append(title,el("small",Math.ceil(item.size/1024)+" KiB"));if(pref.tags?.length)info.append(el("small",pref.tags.join(" · ")));if(!clean)info.append(el("small","No verificada"));
     card.append(thumb,info,actions);
     if(clean){const preview=el("button","Ver imagen");preview.type="button";preview.onclick=async()=>{if(!active(version)||!card.isConnected)return;preview.disabled=true;try{const url=await assetLibrary.preview(item.id);if(!active(version)||!card.isConnected)return;const img=el("img");img.alt=item.library_title||item.name;img.src=url;thumb.replaceChildren(img);preview.hidden=true;}catch(e){if(active(version)&&card.isConnected){thumb.textContent=e.message;preview.disabled=false;}}};actions.append(preview);if(index<4&&item.size<=1024*1024)queueMicrotask(()=>{if(active(version)&&card.isConnected)preview.click();});}
     if(prefsReady&&assetLibrary.setFavorite){const star=el("button",pref.favorite?"★":"☆");star.type="button";star.className="cgaPickerStar";star.dataset.cgaIconOnly="star";star.setAttribute("aria-label",pref.favorite?"Quitar de favoritos":"Agregar a favoritos");star.setAttribute("aria-pressed",String(pref.favorite===true));star.onclick=()=>void writePreference(item.id,()=>assetLibrary.setFavorite(item.id,!pref.favorite),"Favorito actualizado.",()=>[...list.querySelectorAll(".cgaPickerImage")].find(x=>x.dataset.fileId===item.id)?.querySelector(".cgaPickerStar")?.focus());actions.append(star);}
     if(prefsReady&&assetLibrary.setTags){
      const edit=el("button",editing===item.id?"Cerrar etiquetas":"Etiquetas");edit.type="button";edit.className="cgaPickerTagEdit";edit.dataset.fileId=item.id;edit.setAttribute("aria-label","Editar etiquetas de "+(item.library_title||item.name));edit.setAttribute("aria-expanded",String(editing===item.id));edit.onclick=()=>{if(mutation||fileBusy||!active(version))return;editing=editing===item.id?null:item.id;render();if(editing)list.querySelector(".cgaPickerTagInput")?.focus();else focusEdit(item.id);};actions.append(edit);
      if(editing===item.id){const form=el("div"),field=el("input"),save=el("button","Guardar etiquetas"),cancel=el("button","Cancelar edición");form.className="cgaPickerTagEditor";field.type="text";field.className="cgaPickerTagInput";field.setAttribute("aria-label","Etiquetas de la imagen");field.value=(pref.tags||[]).join(", ");field.maxLength=270;field.placeholder="Ej.: Marketing, Firma";save.type=cancel.type="button";
       cancel.onclick=()=>{if(mutation)return;editing=null;render();focusEdit(item.id);};
       save.onclick=()=>{if(mutation||fileBusy||!active(version))return;let tags;try{tags=normalizeFileTags(field.value);}catch(e){status.textContent=e.message;field.focus();return;}void writePreference(item.id,()=>assetLibrary.setTags(item.id,tags),"Etiquetas guardadas.",()=>focusEdit(item.id));};field.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();save.click();}};form.append(field,el("small","Hasta 8 etiquetas separadas por comas."),save,cancel);card.append(form);}
     }
     const pick=el("button","Insertar");pick.type="button";pick.setAttribute("aria-label","Insertar "+item.name);pick.disabled=!clean;pick.onclick=async()=>{if(fileBusy||mutation||!active(version))return;busyFiles(true);const generation=editorGeneration;try{const row=await assetLibrary.get(item.id);if(!active(version))return;const inserted=await insertAsset(row,close,generation,()=>active(version));if(inserted){try{await assetLibrary.markRecent?.(item.id);}catch{}}}catch(e){if(active(version))reportFile(e);}finally{busyFiles(false);}};actions.append(pick);list.append(card);
    }
   }
   search.oninput=tag.onchange=sort.onchange=()=>{if(mutation||fileBusy||!active(revision))return;editing=null;render();};
   const refresh=async()=>{
    const version=++revision;editing=null;prefsReady=false;rows=[];preferences=new Map();status.textContent="";list.dataset.state="loading";list.textContent="Consultando biblioteca…";updateTags();
    try{if(mutation)await mutation.catch(()=>{});if(!active(version))return;const loaded=await assetLibrary.list();if(!active(version))return;rows=loaded;
     if(typeof assetLibrary.listFilePreferences==="function"){try{const loadedPrefs=await assetLibrary.listFilePreferences();if(!active(version))return;preferences=loadedPrefs instanceof Map?loadedPrefs:new Map();prefsReady=loadedPrefs instanceof Map;}catch{if(active(version))status.textContent="Favoritos y etiquetas no disponibles; podés insertar imágenes verificadas.";}}
     if(!active(version))return;if(!prefsReady)view="all";updateTags();render();
    }catch(e){if(active(version)){list.dataset.state="error";list.textContent=e.message||"Biblioteca no disponible.";}}
   };
   picker.onchange=async()=>{const f=picker.files[0];picker.value="";const version=revision;if(!f||fileBusy||mutation||!active(version))return;busyFiles(true);try{const generation=editorGeneration,item=await assetLibrary.upload(f,true);if(!active(version))return;const inserted=await insertAsset(item,close,generation,()=>active(version));if(inserted){try{await assetLibrary.markRecent?.(item.id);}catch{}}}catch(e){if(active(version))reportFile(e);}finally{busyFiles(false);}};
   panel.append(intro,picker,views,search,filters,layout,list,status);button("Actualizar biblioteca","Actualizar biblioteca",()=>{if(!fileBusy)void refresh();},false,panel);panel.refresh=refresh;
  });
  gallery.toggle.addEventListener("click",()=>{if(!gallery.panel.hidden)void gallery.panel.refresh();});
  editor.addEventListener("dragover",e=>{if(e.dataTransfer.types.includes("Files"))e.preventDefault();});
  editor.addEventListener("drop",e=>{const files=Array.from(e.dataTransfer.files);if(!files.length||locked||fileBusy||!check.checked)return;if(files.length!==1){reportFile(Error("Insertá una imagen a la vez."));return;}const generation=editorGeneration;const dropped=document.caretRangeFromPoint?.(e.clientX,e.clientY);if(dropped&&editor.contains(dropped.commonAncestorContainer))range=dropped.cloneRange();busyFiles(true);assetLibrary.upload(files[0],true).then(item=>insertAsset(item,()=>{},generation)).catch(reportFile).finally(()=>busyFiles(false));});
  const resize=el("div");resize.className="cgaMailImageTools";resize.hidden=true;resize.append(el("span","Tamaño de imagen"));
  const widthField=el("input");widthField.type="number";widthField.min="24";widthField.max="800";widthField.step="1";widthField.inputMode="numeric";widthField.setAttribute("aria-label","Ancho de imagen en px");resize.append(widthField);
  let currentImage=null,drag=null;
  const handle=el("button");handle.type="button";handle.className="cgaMailResizeHandle";handle.hidden=true;handle.setAttribute("aria-label","Redimensionar imagen desde esquina inferior derecha");handle.title="Arrastrá para ajustar el ancho; flechas para ajustar con teclado";box.classList.add("cgaMailResizeHost");box.append(handle);
  const validImage=()=>!locked&&check.checked&&currentImage&&editor.contains(currentImage);
  function positionHandle(){
   if(!validImage()){handle.hidden=true;resize.hidden=true;return;}
   const r=currentImage.getBoundingClientRect(),host=box.getBoundingClientRect(),area=editor.getBoundingClientRect();
   const visible=r.width>0&&r.height>0&&r.right>=area.left&&r.right<=area.right+1&&r.bottom>=area.top&&r.bottom<=area.bottom+1;
   handle.hidden=!visible;if(visible){handle.style.left=(r.right-host.left+box.scrollLeft)+"px";handle.style.top=(r.bottom-host.top+box.scrollTop)+"px";}
  }
  function setWidth(value,commit=true){
   if(!validImage()||!Number.isFinite(value))return false;
   const width=Math.max(24,Math.min(800,Math.round(value)));currentImage.setAttribute("width",String(width));currentImage.style.width=width+"px";currentImage.style.height="auto";currentImage.removeAttribute("height");widthField.value=String(width);positionHandle();
   if(commit){update();changedFiles();}return true;
  }
  function selectImage(image){
   currentImage=image;resize.hidden=!validImage();
   if(validImage()){widthField.value=currentImage.getAttribute("width");positionHandle();}else handle.hidden=true;
  }
  function changeWidth(){if(!validImage())return;const n=Number(widthField.value);if(!widthField.value||!Number.isInteger(n)||n<24||n>800){widthField.value=currentImage.getAttribute("width");status.textContent="Usá un ancho entero entre 24 y 800 px.";return;}setWidth(n);}
  widthField.addEventListener("change",changeWidth);widthField.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();changeWidth();}});
  for(const width of [120,240,440,640])button("Ancho "+width+" px",String(width)+" px",()=>setWidth(width),true,resize);
  button("Tamaño original","Original",()=>{if(validImage()&&currentImage.naturalWidth>0)setWidth(currentImage.naturalWidth);else status.textContent="La imagen aún no está disponible.";},true,resize);
  for(const [align,label] of [["left","Izquierda"],["center","Centro"],["right","Derecha"]])button("Alinear imagen: "+label,label,()=>{
   if(!validImage())return;
   const parent=currentImage.parentElement;
   if(parent!==editor&&["DIV","P"].includes(parent.tagName)&&[...parent.childNodes].every(n=>n===currentImage||(n.nodeType===3&&!n.textContent.trim()))){parent.style.textAlign=align;}
   else{const wrapper=el("div");wrapper.style.textAlign=align;currentImage.replaceWith(wrapper);wrapper.append(currentImage);}
   positionHandle();update();changedFiles();
  },true,resize);
  button("Quitar imagen","Quitar",()=>{if(validImage()){currentImage.remove();selectImage(null);update();changedFiles();}},true,resize);box.append(resize);
  handle.addEventListener("pointerdown",e=>{if(!validImage()||e.button!==0)return;e.preventDefault();e.stopPropagation();const r=currentImage.getBoundingClientRect(),w=Number(currentImage.getAttribute("width"));if(!r.width)return;drag={id:e.pointerId,image:currentImage,x:e.clientX,w,scale:w/r.width};handle.setPointerCapture(e.pointerId);});
  handle.addEventListener("pointermove",e=>{if(drag&&drag.id===e.pointerId&&currentImage===drag.image&&validImage())setWidth(drag.w+(e.clientX-drag.x)*drag.scale,false);});
  function finishDrag(e,cancel=false){if(!drag||drag.id!==e.pointerId)return;const previous=drag;drag=null;if(currentImage===previous.image&&validImage()){if(cancel)setWidth(previous.w,false);update();changedFiles();}}
  handle.addEventListener("pointerup",e=>finishDrag(e));handle.addEventListener("pointercancel",e=>finishDrag(e,true));handle.addEventListener("lostpointercapture",e=>finishDrag(e));
  handle.addEventListener("keydown",e=>{if(!validImage()||!["ArrowLeft","ArrowRight","ArrowDown","ArrowUp"].includes(e.key))return;e.preventDefault();setWidth(Number(currentImage.getAttribute("width"))+(["ArrowLeft","ArrowDown"].includes(e.key)?-1:1)*(e.shiftKey?10:1));});
  editor.addEventListener("click",e=>selectImage(e.target.closest("img[data-cga-asset]")));
  editor.addEventListener("scroll",positionHandle);editor.addEventListener("input",positionHandle);
  editor.addEventListener("load",positionHandle,true);
  if(typeof ResizeObserver==="function"){const observer=new ResizeObserver(positionHandle);observer.observe(editor);}
  box.addEventListener("cga-image-tools-reset",()=>selectImage(null));
 }
 async function filesPayload(){if(assetLibrary&&attachmentIds.length)attachmentList();if(fileBusy)throw Error("Esperá a que termine la carga del archivo.");const s=getSource();if(!s.trim()&&!attachmentIds.length)throw Error("Escribí el mensaje o adjuntá un archivo.");let f=pro&&check.checked?"cga-rich-v2":check.checked?"cga-rich-v1":null,b=pro&&check.checked?richPayload(true):combined(s)?outgoingBody(combined(s),check.checked):"";if(!b)f=null;
  const inline=inlineFileIds(b,f),ids=[...attachmentIds,...inline];if(!ids.length)return {body:b,...(f?{format:f}:{})};if(!assetLibrary)throw Error("Biblioteca no disponible.");if(new Set(ids).size!==ids.length||ids.length>FILE_COUNT)throw Error("Máximo 8 archivos distintos; no adjuntes una imagen que ya esté insertada.");
  const items=[];for(const id of ids){const item=await assetLibrary.get(id);if(item.library_archived||item.library_expires_at!=null)throw Error("Hay archivos archivados o temporales. Quitalos antes de enviar.");if(!fileUsageAllowed(item))throw Error("Hay archivos pendientes o bloqueados por el antivirus.");items.push(assetLibrary.descriptor(item,inline.includes(id)?"i":"a"));}return {body:packFiles(b,f,items),format:"cga-files-v1"};
 }

 if(pro&&signatureEditor){popup("Imagen de firma","▧",actions,(panel,close)=>{const asset=MAIL_ASSETS["cga-gradient-1"];const note=el("small","Recurso CGA público. Por ahora solo separador.");const preview=el("img");preview.src=asset.path;preview.alt=asset.alt;preview.width=asset.width;preview.height=asset.height;panel.append(note,preview);button("Insertar separador degradado","Insertar separador degradado",()=>{close();restore();const image=el("img");image.setAttribute("src",asset.path);image.alt=asset.alt;image.width=asset.width;image.height=asset.height;const wrap=el("div");wrap.append(image);document.execCommand("insertHTML",false,wrap.outerHTML+"<div><br></div>");capture();update();},true,panel);},true);}
 if(pro){const aa=button("Mostrar u ocultar formato","Aa",()=>{row.hidden=!row.hidden;aa.setAttribute("aria-expanded",String(!row.hidden));},false,actions);if(!signatureEditor)row.hidden=true;aa.setAttribute("aria-expanded",String(!row.hidden));actions.prepend(aa);popup("Emoji","☺",actions,(panel,close)=>{for(const emoji of ["🙂","😊","👍","🙏","✅","🎉","👋","💡","📅","📌","❤️","🤝"])button("Insertar "+emoji,emoji,()=>{close();restore();document.execCommand("insertText",false,emoji);capture();update();},false,panel);},false);popup("Más opciones","⋮",actions,(panel,close)=>{if(!signatureEditor){plainToggle=button("Modo de texto sin formato","Modo de texto sin formato",()=>{if(check.checked&&editor.querySelector("img")&&!window.confirm("Al usar texto sin formato se quitarán las imágenes insertadas del cuerpo. Los adjuntos se conservan. ¿Continuar?"))return;check.checked=!check.checked;check.dispatchEvent(new Event("change"));close();},false,panel);plainToggle.setAttribute("aria-pressed",String(!check.checked));}button("Corrector ortográfico","Corrector ortográfico",()=>{editor.spellcheck=!editor.spellcheck;status.textContent=editor.spellcheck?"Corrector activado.":"Corrector desactivado.";close();},false,panel);},false);}
 linkApply.onclick=()=>{if(locked)return;const url=safeURL(linkInput.value);if(!url){status.textContent="Ingresá una URL HTTPS válida.";return;}const display=pro?linkText.value.trim():"";if(pro&&!display){status.textContent="Ingresá el texto del enlace.";return;}if(pro)linkMenu.close();restore();const selection=window.getSelection();if(pro?selection.isCollapsed||selection.toString()!==display:selection.isCollapsed){const a=el("a",pro?display:url);a.href=url;document.execCommand("insertHTML",false,a.outerHTML);}else document.execCommand("createLink",false,url);if(pro)linkMenu.close();else linkRow.hidden=true;capture();update();};linkCancel.onclick=()=>{if(pro)linkMenu.close();else linkRow.hidden=true;restore();};
 editor.addEventListener("input",()=>{capture();update();});for(const event of ["keyup","mouseup","touchend","focus"])editor.addEventListener(event,capture);
 editor.addEventListener("click",e=>{if(e.target.closest("a"))e.preventDefault();});editor.addEventListener("paste",e=>{e.preventDefault();if(!locked)document.execCommand("insertText",false,e.clipboardData.getData("text/plain"));update();});editor.addEventListener("drop",e=>e.preventDefault());editor.addEventListener("beforeinput",e=>{if(locked||(!check.checked&&e.inputType.startsWith("format")))e.preventDefault();});
 function controls(){if(locked||!check.checked)box.dispatchEvent(new Event("cga-image-tools-reset"));if(plainToggle)plainToggle.setAttribute("aria-pressed",String(!check.checked));check.disabled=locked||signatureEditor||(!pro&&Boolean(selected()));for(const b of commands)b.disabled=locked||!check.checked;editor.contentEditable=String(!locked);box.disabled=locked;if(locked)for(const m of menus)m.close();}
 if(signatureProvider&&sender){
  const lab=el("label","Firma");choice=el("select");choice.setAttribute("aria-label","Firma del mensaje");lab.append(choice);let sigMenu=null;if(pro)sigMenu=popup("Firma","✎",actions,panel=>panel.append(lab),false);else box.insertBefore(lab,editor);
  function choose(){const sig=selected();if(sig){if(!pro)check.checked=true;if(check.checked)loadSignature(sigView,sig.body);else sigView.textContent=signatureText(sig.body);}else sigView.replaceChildren();sigView.hidden=!sig;controls();update();}
  function refresh(useDefault){const old=choice.value,data=signatureProvider();signatures=data.items.filter(x=>x.account===sender.value).map(x=>({...x}));choice.replaceChildren(new Option("Sin firma",""),...signatures.map(x=>new Option(x.name,x.id)));const wanted=useDefault?data.defaults[sender.value]:old;choice.value=signatures.some(x=>x.id===wanted)?wanted:"";choose();}
  restoreSignature=id=>{choice.value=signatures.some(x=>x.id===id)?id:"";choose();return choice.value===id;};choice.addEventListener("change",choose);sender.addEventListener("change",()=>refresh(true));sigView.addEventListener("click",e=>{if(e.target.closest("a"))e.preventDefault();});button("Actualizar firmas","Actualizar firmas",()=>refresh(false),false,sigMenu?.panel||row);if(manageSignatures)button("Administrar firmas","Administrar firmas",()=>{manageSignatures(()=>{if(box.isConnected&&!locked)refresh(false);});},false,sigMenu?.panel||row);refresh(true);
 }
 if(pro){for(const [label,cmd] of [["Negrita","bold"],["Cursiva","italic"],["Subrayado","underline"],["Tachado","strikeThrough"]]){const b=row.querySelector('button[aria-label="'+label+'"]');if(b){b.setAttribute("aria-pressed","false");toggles.push([b,cmd]);}}}
 check.addEventListener("change",()=>{if(!check.checked){const text=editor.innerText;editor.textContent=text;}if(pro&&selected()){if(check.checked)loadSignature(sigView,selected().body);else sigView.textContent=signatureText(selected().body);}controls();update();});body.addEventListener("input",fromBody);fromBody();controls();
 return {element:box,editor,focus(){editor.focus();},source:getSource,draftValue(){const clone=editor.cloneNode(true);for(const image of clone.querySelectorAll("img[data-cga-asset]")){image.removeAttribute("src");image.removeAttribute("alt");}return clone.innerHTML;},isFileBusy(){return fileBusy;},filesPayload,draftState(){return {source:getSource(),rich:check.checked,signature:choice?.value||"",...(assetLibrary?{attachments:[...attachmentIds]}:{})};},restoreDraft(state){if(!pro||signatureEditor)throw Error("Editor incompatible.");check.checked=state.rich;body.value=state.source;attachmentIds=Array.isArray(state.attachments)?[...state.attachments]:[];if(assetLibrary)attachmentList();fromBody();const found=restoreSignature?restoreSignature(state.signature):!state.signature;controls();return found;},lock(value){locked=value;controls();},payload(){const s=getSource();if(!s.trim())throw Error("Escribí el mensaje.");if(pro&&check.checked){const b=richPayload(true);if(attachmentIds.length||inlineFileIds(b,"cga-rich-v2").length)throw Error("Usá el envío con manifiesto de archivos.");return {body:b,format:"cga-rich-v2"};}if(attachmentIds.length)throw Error("Usá el envío con manifiesto de archivos.");return {body:outgoingBody(combined(s),check.checked),...(check.checked?{format:"cga-rich-v1"}:{})};}};
}
