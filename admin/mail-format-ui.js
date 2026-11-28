import {renderMail,outgoingBody} from "./mail-format.js?v=1";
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
export function attachMailFormat(body,{signatureProvider=null,sender=null,defaultRich=true,maxLength=5000,manageSignatures=null,label="Mensaje",signatureEditor=false}={}){
 const box=el("fieldset");box.className="cgaMailFormat";box.append(el("legend",label));
 const check=el("input"),option=el("label");check.type="checkbox";check.style.cssText="width:auto;min-height:0;margin-right:6px";check.checked=defaultRich;option.append(check,document.createTextNode("Correo con formato"));if(!signatureEditor)box.append(option);
 const row=el("div");row.className="cgaMailToolbar";row.setAttribute("role","group");row.setAttribute("aria-label","Herramientas de formato");box.append(row);
 const editor=el("div");editor.className="cgaMailVisual";editor.contentEditable="true";editor.setAttribute("role","textbox");editor.setAttribute("aria-label",label);editor.setAttribute("aria-multiline","true");editor.setAttribute("data-placeholder",signatureEditor?"Escribí tu firma":"Escribí tu mensaje");editor.spellcheck=true;
 body.hidden=true;body.required=false;body.tabIndex=-1;body.classList.add("cgaMailSource");body.setAttribute("aria-hidden","true");
 const linkRow=el("div");linkRow.className="cgaMailLinkRow";linkRow.hidden=true;const linkInput=el("input");linkInput.type="text";linkInput.inputMode="url";linkInput.placeholder="https://";linkInput.setAttribute("aria-label","URL HTTPS");const linkApply=el("button","Aplicar enlace"),linkCancel=el("button","Cancelar enlace");linkApply.type=linkCancel.type="button";linkRow.append(linkInput,linkApply,linkCancel);box.append(linkRow,editor);
 const sigView=el("div");sigView.className="cgaMailSignaturePreview";sigView.hidden=true;sigView.setAttribute("aria-label","Firma seleccionada");const status=el("p");status.className="cgaMailFormatStatus";status.setAttribute("role","status");box.append(sigView,status);
 let signatures=[],choice=null,locked=false,range=null,invalid="",source="";const commands=[];
 function capture(){const s=window.getSelection();if(s.rangeCount&&editor.contains(s.anchorNode)&&editor.contains(s.focusNode))range=s.getRangeAt(0).cloneRange();}
 function restore(){const saved=range?.cloneRange();editor.focus();const s=window.getSelection();if(saved&&editor.contains(saved.commonAncestorContainer)){s.removeAllRanges();s.addRange(saved);}else{const r=document.createRange();r.selectNodeContents(editor);r.collapse(false);s.removeAllRanges();s.addRange(r);}}
 function selected(){return signatures.find(x=>x.id===choice?.value);}
 function combined(s){const sig=selected();return s+(sig?(s?"\n\n":"")+sig.body:"");}
 function update(){try{source=serialize(editor,check.checked);if(source.length>maxLength||(!signatureEditor&&combined(source).length+(check.checked?14:0)>5000))throw Error("El mensaje o la firma excede el límite.");invalid="";body.value=source;}catch(e){invalid=e.message||"Revisá el formato.";}status.textContent=invalid;editor.setAttribute("aria-invalid",String(Boolean(invalid)));}
 function getSource(){update();if(invalid)throw Error(invalid);return source;}
 function fromBody(){range=null;if(check.checked)load(editor,body.value);else editor.textContent=body.value;update();}
 function command(name,arg){if(locked||!check.checked)return;restore();document.execCommand(name,false,arg??null);capture();update();}
 function button(label,text,fn,richOnly=true){const b=el("button",text);b.type="button";b.title=label;b.setAttribute("aria-label",label);b.addEventListener("pointerdown",e=>{capture();e.preventDefault();});b.onclick=()=>{if(!locked)fn();};row.append(b);if(richOnly)commands.push(b);return b;}
 button("Negrita","B",()=>command("bold")).style.fontWeight="700";button("Cursiva","I",()=>command("italic")).style.fontStyle="italic";button("Subrayado","U",()=>command("underline")).style.textDecoration="underline";
 button("Lista con viñetas","• Lista",()=>command("insertUnorderedList"));button("Lista numerada","1. Lista",()=>command("insertOrderedList"));
 button("Enlace","Enlace",()=>{capture();linkRow.hidden=false;linkInput.value="https://";linkInput.focus();});
 button("Quitar formato","Quitar formato",()=>{restore();document.execCommand("removeFormat");document.execCommand("unlink");capture();update();});
 button("Deshacer","Deshacer",()=>{restore();document.execCommand("undo");capture();update();},false);button("Rehacer","Rehacer",()=>{restore();document.execCommand("redo");capture();update();},false);
 linkApply.onclick=()=>{if(locked)return;const url=safeURL(linkInput.value);if(!url){status.textContent="Ingresá una URL HTTPS válida.";return;}restore();if(window.getSelection().isCollapsed){const a=el("a",url);a.href=url;document.execCommand("insertHTML",false,a.outerHTML);}else document.execCommand("createLink",false,url);linkRow.hidden=true;capture();update();};linkCancel.onclick=()=>{linkRow.hidden=true;restore();};
 editor.addEventListener("input",()=>{capture();update();});for(const event of ["keyup","mouseup","touchend","focus"])editor.addEventListener(event,capture);
 editor.addEventListener("click",e=>{if(e.target.closest("a"))e.preventDefault();});editor.addEventListener("paste",e=>{e.preventDefault();if(!locked)document.execCommand("insertText",false,e.clipboardData.getData("text/plain"));update();});editor.addEventListener("drop",e=>e.preventDefault());editor.addEventListener("beforeinput",e=>{if(locked||(!check.checked&&e.inputType.startsWith("format")))e.preventDefault();});
 function controls(){check.disabled=locked||signatureEditor||Boolean(selected());for(const b of commands)b.disabled=locked||!check.checked;editor.contentEditable=String(!locked);box.disabled=locked;}
 if(signatureProvider&&sender){
  const lab=el("label","Firma");choice=el("select");choice.setAttribute("aria-label","Firma del mensaje");lab.append(choice);box.insertBefore(lab,editor);
  function choose(){const sig=selected();if(sig){check.checked=true;load(sigView,sig.body);}else sigView.replaceChildren();sigView.hidden=!sig;controls();update();}
  function refresh(useDefault){const old=choice.value,data=signatureProvider();signatures=data.items.filter(x=>x.account===sender.value).map(x=>({...x}));choice.replaceChildren(new Option("Sin firma",""),...signatures.map(x=>new Option(x.name,x.id)));const wanted=useDefault?data.defaults[sender.value]:old;choice.value=signatures.some(x=>x.id===wanted)?wanted:"";choose();}
  choice.addEventListener("change",choose);sender.addEventListener("change",()=>refresh(true));sigView.addEventListener("click",e=>{if(e.target.closest("a"))e.preventDefault();});button("Actualizar firmas","Actualizar firmas",()=>refresh(false),false);if(manageSignatures)button("Administrar firmas","Administrar firmas",()=>manageSignatures(()=>{if(box.isConnected&&!locked)refresh(false);}),false);refresh(true);
 }
 check.addEventListener("change",()=>{if(!check.checked){const text=editor.innerText;editor.textContent=text;}controls();update();});body.addEventListener("input",fromBody);fromBody();controls();
 return {element:box,editor,focus(){editor.focus();},source:getSource,draftValue(){return editor.innerHTML;},lock(value){locked=value;controls();},payload(){const s=getSource();if(!s.trim())throw Error("Escribí el mensaje.");return {body:outgoingBody(combined(s),check.checked),...(check.checked?{format:"cga-rich-v1"}:{})};}};
}
