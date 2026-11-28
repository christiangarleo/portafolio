import {renderMail,outgoingBody} from "./mail-format.js?v=1";
export function attachMailFormat(body,{signatureProvider=null,sender=null,defaultRich=false,maxLength=5000,previewOpen=false}={}){
 const box=document.createElement("fieldset");box.className="cgaMailFormat";box.style.cssText="border:0;padding:0;margin:8px 0;min-width:0";
 const legend=document.createElement("legend");legend.textContent="Formato del mensaje";box.append(legend);
 const options=document.createElement("label"),check=document.createElement("input");check.type="checkbox";check.style.cssText="width:auto;min-height:0;margin-right:6px";check.checked=defaultRich;options.append(check,document.createTextNode("Enviar con formato HTML"));box.append(options);
 const row=document.createElement("div");row.style.cssText="display:flex;flex-wrap:wrap;gap:6px;margin:8px 0";box.append(row);
 const preview=document.createElement("details"),summary=document.createElement("summary"),display=document.createElement("div");summary.textContent="Vista previa";display.style.cssText="background:#fff;color:#202124;padding:12px;border-radius:8px;overflow-wrap:anywhere";preview.open=previewOpen;preview.append(summary,display);box.append(preview);
 display.addEventListener("click",event=>{if(event.target.closest("a"))event.preventDefault();});
 let signatures=[],choice=null;
 function combined(){const sig=signatures.find(x=>x.id===choice?.value);return body.value+(sig?(body.value?"\n\n":"")+sig.body:"");}
 function update(){try{const source=combined();if(check.checked){display.style.whiteSpace="normal";display.innerHTML=renderMail(source).html;}else{display.textContent=source;display.style.whiteSpace="pre-wrap";}}catch{display.textContent="El mensaje excede el límite.";}body.maxLength=Math.min(maxLength,check.checked?4986:5000);}
 function button(label,fn){const b=document.createElement("button");b.type="button";b.textContent=label;b.style.cssText="min-height:44px;width:auto;flex:0 1 auto;padding:8px 12px";b.addEventListener("pointerdown",ev=>ev.preventDefault());b.onclick=()=>{if(body.disabled)return;fn();update();};row.append(b);}
 function insert(s){const a=body.selectionStart,b=body.selectionEnd;if(body.value.length-(b-a)+s.length>Math.min(maxLength,4986)){display.textContent="El mensaje excede el límite.";preview.open=true;return;}body.setRangeText(s,a,b,"end");check.checked=true;preview.open=true;body.dispatchEvent(new Event("input"));body.focus();}
 function wrap(mark,placeholder){insert(mark+(body.value.slice(body.selectionStart,body.selectionEnd)||placeholder)+mark);}
 button("Negrita",()=>wrap("**","texto"));button("Cursiva",()=>wrap("_","texto"));button("Subrayado",()=>wrap("++","texto"));
 button("Lista",()=>insert("- "+(body.value.slice(body.selectionStart,body.selectionEnd)||"Elemento").replace(/\n/g,"\n- ")));
 button("Enlace",()=>insert("["+(body.value.slice(body.selectionStart,body.selectionEnd)||"Sitio web")+"](https://christianarleo.com)"));
 if(signatureProvider&&sender){
  const label=document.createElement("label");label.textContent="Firma";choice=document.createElement("select");choice.setAttribute("aria-label","Firma del mensaje");label.append(choice);box.insertBefore(label,preview);
  function selectSignature(){const active=signatures.some(x=>x.id===choice.value);if(active)check.checked=true;check.disabled=active;preview.open=active||preview.open;update();}
  function refresh(useDefault){const old=choice.value;const data=signatureProvider();signatures=data.items.filter(x=>x.account===sender.value).map(x=>({...x}));choice.replaceChildren(new Option("Sin firma",""),...signatures.map(x=>new Option(x.name,x.id)));const preferred=useDefault?data.defaults[sender.value]:old;choice.value=signatures.some(x=>x.id===preferred)?preferred:"";selectSignature();}
  choice.addEventListener("change",selectSignature);sender.addEventListener("change",()=>refresh(true));
  button("Actualizar firmas",()=>refresh(false));refresh(true);
 }
 const hint=document.createElement("small");hint.textContent="Seleccioná texto y aplicá formato. Editá los enlaces en el texto y revisá la vista previa.";box.append(hint);
 check.addEventListener("change",update);body.addEventListener("input",update);update();
 return {element:box,lock(value){box.disabled=value;},payload(){if(!body.value.trim())throw Error("Escribí el mensaje.");return {body:outgoingBody(combined(),check.checked),...(check.checked?{format:"cga-rich-v1"}:{})};}};
}
