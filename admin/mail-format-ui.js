import {renderMail,outgoingBody,outgoingRichV2,decodeOutgoing,PREFIX_V2,MAIL_FONTS,MAIL_SIZES,MAIL_ASSETS,sentText,parseRichV2} from "./mail-format.js?v=3";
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
  if(n.nodeType===3){n.textContent.split(/\r\n?|\n/).forEach((p,i)=>{if(i)flush(true,ctx);append(p,s,ctx);});return;}if(n.nodeType!==1)return;const tag=n.tagName;if(tag==="BR"){flush(true,ctx);return;}if(tag==="IMG"){const asset=Object.keys(MAIL_ASSETS).find(k=>n.getAttribute("src")===MAIL_ASSETS[k].path);if(!asset)throw Error("Imagen no autorizada.");if(ctx.k!=="p")throw Error("Insertá la imagen fuera de una lista o cita.");flush();out.push({k:"img",x:asset,...(["center","right"].includes(ctx.a)?{a:ctx.a}:{})});return;}
  if(!["B","STRONG","I","EM","U","S","STRIKE","DEL","A","SPAN","FONT","DIV","P","BLOCKQUOTE","UL","OL","LI"].includes(tag))throw Error("Formato no compatible. Quitá el formato.");
  const next={...s},b={...ctx},style=n.style;const mark=({B:1,STRONG:1,I:2,EM:2,U:4,S:8,STRIKE:8,DEL:8})[tag];if(mark)next.m=(next.m||0)|mark;
  if(style.fontWeight){if(style.fontWeight==="bold"||Number(style.fontWeight)>=600)next.m=(next.m||0)|1;else if(style.fontWeight==="normal"||Number(style.fontWeight)<600)next.m=(next.m||0)&~1;}
  if(style.fontStyle==="italic")next.m=(next.m||0)|2;else if(style.fontStyle==="normal")next.m=(next.m||0)&~2;
  if(style.textDecorationLine.includes("underline"))next.m=(next.m||0)|4;if(style.textDecorationLine.includes("line-through"))next.m=(next.m||0)|8;
  if(tag==="A"){next.l=safeURL(n.getAttribute("href")||"");if(!next.l)throw Error("Usá enlaces HTTPS válidos.");}
  const face=n.getAttribute("face")||style.fontFamily;if(face)next.f=fontKey(face);const size=n.getAttribute("size")||style.fontSize;if(size)next.z=sizeKey(size);const color=n.getAttribute("color")||style.color;if(color){/* Chromium may copy the CGA theme default into wrappers on alignment. Never serialize application theme CSS. */if(/^var\(\s*--cga-text\s*,\s*#202124\s*\)$/.test(color))delete next.c;else next.c=hexColor(color);}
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
function loadV2(editor,body){const t=document.createElement("template");t.innerHTML=decodeOutgoing(body,"cga-rich-v2").html;const root=t.content.firstElementChild;for(const img of root.querySelectorAll("img")){const asset=Object.values(MAIL_ASSETS).find(a=>img.getAttribute("src")==="https://christianarleo.com"+a.path);if(!asset)throw Error("Imagen no autorizada.");img.setAttribute("src",asset.path);}for(const e of root.querySelectorAll("blockquote"))e.style.removeProperty("padding-inline-start");for(const e of root.querySelectorAll("a")){if(e.style.color==="rgb(23, 94, 168)")e.style.removeProperty("color");e.style.removeProperty("text-decoration");}editor.replaceChildren(...root.childNodes);}


const iconPaths={"Negrita":"M7 4h6a4 4 0 0 1 0 8H7m0 0h7a4 4 0 0 1 0 8H7V4","Cursiva":"M10 4h8M6 20h8M15 4 9 20","Subrayado":"M6 4v8a6 6 0 0 0 12 0V4M4 21h16","Tachado":"M6 8c0-5 12-5 12 0M3 12h18M6 16c0 5 12 5 12 0","Alineación":"M3 5h18M3 10h12M3 15h18M3 20h12","Izquierda":"M3 5h18M3 10h12M3 15h18M3 20h12","Centro":"M3 5h18M6 10h12M3 15h18M6 20h12","Derecha":"M3 5h18M9 10h12M3 15h18M9 20h12","Justificado":"M3 5h18M3 10h18M3 15h18M3 20h18","Lista con viñetas":"M8 5h13M8 12h13M8 19h13M3 5h1M3 12h1M3 19h1","Lista numerada":"M8 5h13M8 12h13M8 19h13M2 3h2v4M2 10h3l-3 4h3M2 17h3v4H2","Disminuir sangría":"M3 5h18M10 10h11M10 15h11M3 20h18M7 9l-4 3 4 3","Aumentar sangría":"M3 5h18M10 10h11M10 15h11M3 20h18M3 9l4 3-4 3","Cita":"M4 5h6v7l-4 5m8-12h6v7l-4 5M4 5v7h6M14 5v7h6","Enlace":"M10 14l4-4M8 16l-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0M16 8l1-1a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0","Quitar formato":"M4 4h16M12 4l-4 15M3 3l18 18","Deshacer":"M9 5l-6 6 6 6M3 11h11a6 6 0 0 1 6 6","Rehacer":"M15 5l6 6-6 6M21 11H10a6 6 0 0 0-6 6","Firma":"M3 21l5-1L21 7l-4-4L4 16l-1 5M14 6l4 4","Emoji":"M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20M7 14q5 6 10 0M8 9h.1M16 9h.1","Imagen de firma":"M3 3h18v18H3zM3 17l6-6 4 4 3-3 5 5M16 7h.1","Más opciones":"M12 4h.1M12 12h.1M12 20h.1"};
function mailIcon(label){const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg"),p=document.createElementNS(ns,"path");svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");svg.setAttribute("fill","none");svg.setAttribute("stroke","currentColor");svg.setAttribute("stroke-width","1.8");svg.setAttribute("stroke-linecap","round");svg.setAttribute("stroke-linejoin","round");p.setAttribute("d",iconPaths[label]);svg.append(p);return svg;}

export function attachMailFormat(body,{signatureProvider=null,sender=null,defaultRich=true,maxLength=5000,manageSignatures=null,label="Mensaje",signatureEditor=false,richVersion=1}={}){
 const pro=richVersion===2;
 const box=el("fieldset");box.className="cgaMailFormat"+(pro?" cgaMailPro":"");box.append(el("legend",label));
 const check=el("input"),option=el("label");check.type="checkbox";check.style.cssText="width:auto;min-height:0;margin-right:6px";check.checked=defaultRich;option.append(check,document.createTextNode("Correo con formato"));if(!signatureEditor&&!pro)box.append(option);
 const row=el("div");row.className="cgaMailToolbar";row.setAttribute("role","group");row.setAttribute("aria-label","Herramientas de formato");box.append(row);
 const editor=el("div");editor.className="cgaMailVisual";editor.contentEditable="true";editor.setAttribute("role","textbox");editor.setAttribute("aria-label",label);editor.setAttribute("aria-multiline","true");editor.setAttribute("data-placeholder",signatureEditor?"Escribí tu firma":"Escribí tu mensaje");editor.spellcheck=true;
 body.hidden=true;body.required=false;body.tabIndex=-1;body.classList.add("cgaMailSource");body.setAttribute("aria-hidden","true");
 const linkRow=el("div");linkRow.className="cgaMailLinkRow";linkRow.hidden=true;const linkInput=el("input");linkInput.type="text";linkInput.inputMode="url";linkInput.placeholder="https://";linkInput.setAttribute("aria-label","URL HTTPS");const linkApply=el("button","Aplicar enlace"),linkCancel=el("button","Cancelar enlace");linkApply.type=linkCancel.type="button";const linkText=el("input");linkText.type="text";linkText.setAttribute("aria-label","Texto para mostrar");linkText.maxLength=1000;const linkLabel=el("label","Enlace");linkLabel.append(linkInput);if(pro){const textLabel=el("label","Texto para mostrar");textLabel.append(linkText);linkRow.append(textLabel,linkLabel,linkApply,linkCancel);}else linkRow.append(linkInput,linkApply,linkCancel);box.append(linkRow,editor);
 const sigView=el("div");sigView.className="cgaMailSignaturePreview";sigView.hidden=true;sigView.setAttribute("aria-label","Firma seleccionada");const status=el("p");status.className="cgaMailFormatStatus";status.setAttribute("role","status");box.append(sigView,status);
 const actions=el("div");actions.className="cgaMailActions";if(pro)box.append(row,actions);
 let signatures=[],choice=null,locked=false,range=null,invalid="",source="";const commands=[];const menus=[];const toggles=[];let alignmentMenu=null,linkMenu=null,plainToggle=null,restoreSignature=null;
 function capture(){const s=window.getSelection();if(s.rangeCount&&editor.contains(s.anchorNode)&&editor.contains(s.focusNode)){range=s.getRangeAt(0).cloneRange();for(const [b,cmd] of toggles)b.setAttribute("aria-pressed",String(document.queryCommandState(cmd)));if(alignmentMenu){const active=[["justifyCenter","Centro"],["justifyRight","Derecha"],["justifyFull","Justificado"]].find(([cmd])=>document.queryCommandState(cmd))?.[1]||"Izquierda";alignmentMenu.toggle.replaceChildren(mailIcon(active));for(const b of alignmentMenu.panel.querySelectorAll("button"))b.setAttribute("aria-pressed",String(b.getAttribute("aria-label")===active));}}}
 function restore(){const saved=range?.cloneRange();editor.focus();const s=window.getSelection();if(saved&&editor.contains(saved.commonAncestorContainer)){s.removeAllRanges();s.addRange(saved);}else{const r=document.createRange();r.selectNodeContents(editor);r.collapse(false);s.removeAllRanges();s.addRange(r);}}
 function selected(){return signatures.find(x=>x.id===choice?.value);}
 function signatureText(value){return value.startsWith(PREFIX_V2)?sentText(value):renderMail(value).text;}
 function loadSignature(target,value){if(value.startsWith(PREFIX_V2))loadV2(target,value);else load(target,value);}
 function combined(s){const sig=selected();return s+(sig?(s?"\n\n":"")+(pro&&!check.checked?signatureText(sig.body):sig.body):"");}
 function richPayload(includeSignature=false){const b=richBlocks(editor);if(!b.some(x=>x.r?.some(r=>r[0].trim())))return "";if(includeSignature&&selected())b.push({k:"p",r:[]},...(selected().body.startsWith(PREFIX_V2)?parseRichV2(selected().body).b:richBlocks(sigView)));return outgoingRichV2({v:2,b});}
 function update(){try{source=pro&&check.checked?richPayload():serialize(editor,check.checked);if(pro&&check.checked&&source)richPayload(true);if(source.length>maxLength||((!pro||!check.checked)&&!signatureEditor&&combined(source).length+(check.checked?14:0)>5000))throw Error("El mensaje o la firma excede el límite.");invalid="";body.value=source;}catch(e){invalid=e.message==="invalid_rich_v2"?"El formato o el mensaje supera el límite de 5000 caracteres.":e.message||"Revisá el formato.";}status.textContent=invalid;editor.setAttribute("aria-invalid",String(Boolean(invalid)));}
 function getSource(){update();if(invalid)throw Error(invalid);return source;}
 function fromBody(){range=null;if(pro&&check.checked&&body.value.startsWith(PREFIX_V2))loadV2(editor,body.value);else if(check.checked)load(editor,body.value);else editor.textContent=body.value;update();}
 function command(name,arg){if(locked||(!check.checked&&!["undo","redo"].includes(name)))return;restore();document.execCommand(name,false,arg??null);capture();update();}
 function button(label,text,fn,richOnly=true,parent=row){const b=el("button",text);if(pro&&Object.hasOwn(iconPaths,label)){b.replaceChildren(mailIcon(label));b.classList.add("cgaMailIcon");}b.type="button";b.title=label;b.setAttribute("aria-label",label);b.addEventListener("pointerdown",e=>{capture();e.preventDefault();});b.onclick=()=>{if(!locked)fn();};parent.append(b);if(richOnly)commands.push(b);return b;}
 function dropdown(label,items,onSelect){
 const select=el("select");select.setAttribute("aria-label",label);select.title=label;select.append(new Option(label,""),...Object.entries(items).map(([v,t])=>new Option(t,v)));
 select.addEventListener("pointerdown",capture);select.addEventListener("change",()=>{const v=select.value;select.value="";if(v&&!locked)onSelect(v);});row.append(select);commands.push(select);return select;
 }
 function popup(label,glyph,parent,build,richOnly=true){
 const panel=el("div");panel.className="cgaMailPopup";panel.hidden=true;panel.setAttribute("role","group");panel.setAttribute("aria-label",label);const native=typeof panel.showPopover==="function";if(native)panel.setAttribute("popover","manual");
 const wrap=el("div");wrap.className="cgaMailPopupWrap";parent.append(wrap);
 function close(){if(native&&panel.matches(":popover-open"))panel.hidePopover();panel.hidden=true;toggle.setAttribute("aria-expanded","false");}
 function place(){
  const vw=document.documentElement.clientWidth,vh=window.innerHeight,margin=8,rect=toggle.getBoundingClientRect();
  const width=Math.min(panel.classList.contains("cgaMailPalettes")?480:280,vw-2*margin);
  Object.assign(panel.style,{position:"fixed",inset:"auto",margin:"0",width:width+"px",maxWidth:width+"px",maxHeight:Math.min(420,vh-2*margin)+"px",left:Math.max(margin,Math.min(rect.left,vw-width-margin))+"px",top:margin+"px"});
  const h=panel.getBoundingClientRect().height,above=rect.top-h-margin,below=rect.bottom+margin;
  panel.style.top=Math.max(margin,Math.min(above>=margin?above:below+h<=vh-margin?below:(vh-h)/2,vh-h-margin))+"px";
 }
 const toggle=button(label,glyph,()=>{capture();if(!panel.hidden){close();return;}for(const m of menus)m.close();panel.hidden=false;if(native)panel.showPopover();place();toggle.setAttribute("aria-expanded","true");},richOnly,wrap);toggle.setAttribute("aria-expanded","false");wrap.append(panel);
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
 popup("Colores","A ▾",row,(panel,close)=>{panel.classList.add("cgaMailPalettes");for(const [label,cmd] of [["Color de texto","foreColor"],["Color de fondo","hiliteColor"]]){const section=el("div");section.append(el("strong",label));const grid=el("div");grid.className="cgaMailSwatches";for(const color of palette){const sw=button(label+" "+color,"",()=>{close();command(cmd,color);},true,grid);sw.className="cgaMailSwatch";sw.style.backgroundColor=color;}section.append(grid);panel.append(section);}});
 alignmentMenu=popup("Alineación","",row,(panel,close)=>{panel.classList.add("cgaMailAlignMenu");for(const [cmd,label] of [["justifyLeft","Izquierda"],["justifyCenter","Centro"],["justifyRight","Derecha"],["justifyFull","Justificado"]])button(label,"",()=>{close();command(cmd);},true,panel);});
 }
 button("Lista con viñetas",pro?"☷":"• Lista",()=>command("insertUnorderedList"));button("Lista numerada",pro?"≡":"1. Lista",()=>command("insertOrderedList"));
 if(pro){button("Disminuir sangría","⇤",()=>command("outdent"));button("Aumentar sangría","⇥",()=>command("indent"));button("Cita","❞",()=>command("formatBlock","blockquote"));}

 if(pro){linkMenu=popup("Enlace","",actions,(panel)=>{panel.classList.add("cgaMailLinkPopup");panel.append(linkRow);linkRow.hidden=false;});linkMenu.toggle.addEventListener("click",()=>{if(!linkMenu.panel.hidden){linkText.value=range?.toString()||"";linkInput.value="https://";linkInput.focus();}});}else button("Enlace","Enlace",()=>{capture();linkRow.hidden=false;linkInput.value="https://";linkInput.focus();},true,row);
 button("Quitar formato",pro?"Tx":"Quitar formato",()=>{restore();document.execCommand("removeFormat");document.execCommand("unlink");capture();update();});
 button("Deshacer",pro?"↶":"Deshacer",()=>{restore();document.execCommand("undo");capture();update();},false);button("Rehacer",pro?"↷":"Rehacer",()=>{restore();document.execCommand("redo");capture();update();},false);
 if(pro&&signatureEditor){popup("Imagen de firma","▧",actions,(panel,close)=>{const asset=MAIL_ASSETS["cga-gradient-1"];const note=el("small","Recurso CGA público. Por ahora solo separador.");const preview=el("img");preview.src=asset.path;preview.alt=asset.alt;preview.width=asset.width;preview.height=asset.height;panel.append(note,preview);button("Insertar separador degradado","Insertar separador degradado",()=>{close();restore();const image=el("img");image.setAttribute("src",asset.path);image.alt=asset.alt;image.width=asset.width;image.height=asset.height;const wrap=el("div");wrap.append(image);document.execCommand("insertHTML",false,wrap.outerHTML+"<div><br></div>");capture();update();},true,panel);},true);}
 if(pro){const aa=button("Mostrar u ocultar formato","Aa",()=>{row.hidden=!row.hidden;aa.setAttribute("aria-expanded",String(!row.hidden));},false,actions);aa.setAttribute("aria-expanded","true");actions.prepend(aa);popup("Emoji","☺",actions,(panel,close)=>{for(const emoji of ["🙂","😊","👍","🙏","✅","🎉","👋","💡","📅","📌","❤️","🤝"])button("Insertar "+emoji,emoji,()=>{close();restore();document.execCommand("insertText",false,emoji);capture();update();},false,panel);},false);popup("Más opciones","⋮",actions,(panel,close)=>{if(!signatureEditor){plainToggle=button("Modo de texto sin formato","Modo de texto sin formato",()=>{check.checked=!check.checked;check.dispatchEvent(new Event("change"));close();},false,panel);plainToggle.setAttribute("aria-pressed",String(!check.checked));}button("Corrector ortográfico","Corrector ortográfico",()=>{editor.spellcheck=!editor.spellcheck;status.textContent=editor.spellcheck?"Corrector activado.":"Corrector desactivado.";close();},false,panel);},false);}
 linkApply.onclick=()=>{if(locked)return;const url=safeURL(linkInput.value);if(!url){status.textContent="Ingresá una URL HTTPS válida.";return;}const display=pro?linkText.value.trim():"";if(pro&&!display){status.textContent="Ingresá el texto del enlace.";return;}restore();const selection=window.getSelection();if(pro?selection.isCollapsed||selection.toString()!==display:selection.isCollapsed){const a=el("a",pro?display:url);a.href=url;document.execCommand("insertHTML",false,a.outerHTML);}else document.execCommand("createLink",false,url);if(pro)linkMenu.close();else linkRow.hidden=true;capture();update();};linkCancel.onclick=()=>{if(pro)linkMenu.close();else linkRow.hidden=true;restore();};
 editor.addEventListener("input",()=>{capture();update();});for(const event of ["keyup","mouseup","touchend","focus"])editor.addEventListener(event,capture);
 editor.addEventListener("click",e=>{if(e.target.closest("a"))e.preventDefault();});editor.addEventListener("paste",e=>{e.preventDefault();if(!locked)document.execCommand("insertText",false,e.clipboardData.getData("text/plain"));update();});editor.addEventListener("drop",e=>e.preventDefault());editor.addEventListener("beforeinput",e=>{if(locked||(!check.checked&&e.inputType.startsWith("format")))e.preventDefault();});
 function controls(){if(plainToggle)plainToggle.setAttribute("aria-pressed",String(!check.checked));check.disabled=locked||signatureEditor||(!pro&&Boolean(selected()));for(const b of commands)b.disabled=locked||!check.checked;editor.contentEditable=String(!locked);box.disabled=locked;if(locked)for(const m of menus)m.close();}
 if(signatureProvider&&sender){
  const lab=el("label","Firma");choice=el("select");choice.setAttribute("aria-label","Firma del mensaje");lab.append(choice);let sigMenu=null;if(pro)sigMenu=popup("Firma","✎",actions,panel=>panel.append(lab),false);else box.insertBefore(lab,editor);
  function choose(){const sig=selected();if(sig){if(!pro)check.checked=true;if(check.checked)loadSignature(sigView,sig.body);else sigView.textContent=signatureText(sig.body);}else sigView.replaceChildren();sigView.hidden=!sig;controls();update();}
  function refresh(useDefault){const old=choice.value,data=signatureProvider();signatures=data.items.filter(x=>x.account===sender.value).map(x=>({...x}));choice.replaceChildren(new Option("Sin firma",""),...signatures.map(x=>new Option(x.name,x.id)));const wanted=useDefault?data.defaults[sender.value]:old;choice.value=signatures.some(x=>x.id===wanted)?wanted:"";choose();}
  restoreSignature=id=>{choice.value=signatures.some(x=>x.id===id)?id:"";choose();return choice.value===id;};choice.addEventListener("change",choose);sender.addEventListener("change",()=>refresh(true));sigView.addEventListener("click",e=>{if(e.target.closest("a"))e.preventDefault();});button("Actualizar firmas","Actualizar firmas",()=>refresh(false),false,sigMenu?.panel||row);if(manageSignatures)button("Administrar firmas","Administrar firmas",()=>{manageSignatures(()=>{if(box.isConnected&&!locked)refresh(false);});},false,sigMenu?.panel||row);refresh(true);
 }
 if(pro){for(const [label,cmd] of [["Negrita","bold"],["Cursiva","italic"],["Subrayado","underline"],["Tachado","strikeThrough"]]){const b=row.querySelector('button[aria-label="'+label+'"]');if(b){b.setAttribute("aria-pressed","false");toggles.push([b,cmd]);}}}
 check.addEventListener("change",()=>{if(!check.checked){const text=editor.innerText;editor.textContent=text;}if(pro&&selected()){if(check.checked)loadSignature(sigView,selected().body);else sigView.textContent=signatureText(selected().body);}controls();update();});body.addEventListener("input",fromBody);fromBody();controls();
 return {element:box,editor,focus(){editor.focus();},source:getSource,draftValue(){return editor.innerHTML;},draftState(){return {source:getSource(),rich:check.checked,signature:choice?.value||""};},restoreDraft(state){if(!pro||signatureEditor)throw Error("Editor incompatible.");check.checked=state.rich;body.value=state.source;fromBody();const found=restoreSignature?restoreSignature(state.signature):!state.signature;controls();return found;},lock(value){locked=value;controls();},payload(){const s=getSource();if(!s.trim())throw Error("Escribí el mensaje.");if(pro&&check.checked)return {body:richPayload(true),format:"cga-rich-v2"};return {body:outgoingBody(combined(s),check.checked),...(check.checked?{format:"cga-rich-v1"}:{})};}};
}
