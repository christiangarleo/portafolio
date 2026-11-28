import {renderMail,outgoingBody} from "./mail-format.js?v=1";
export function attachMailFormat(body){
 const box=document.createElement("fieldset");box.className="cgaMailFormat";box.style.cssText="border:0;padding:0;margin:8px 0;min-width:0";
 const legend=document.createElement("legend");legend.textContent="Formato del mensaje";box.append(legend);
 const options=document.createElement("label"),check=document.createElement("input");check.type="checkbox";check.style.cssText="width:auto;min-height:0;margin-right:6px";options.append(check,document.createTextNode("Enviar con formato HTML"));box.append(options);
 const row=document.createElement("div");row.style.cssText="display:flex;flex-wrap:wrap;gap:6px;margin:8px 0";box.append(row);
 const preview=document.createElement("details"),summary=document.createElement("summary"),display=document.createElement("div");summary.textContent="Vista previa";display.style.cssText="background:#fff;color:#202124;padding:12px;border-radius:8px;overflow-wrap:anywhere";preview.append(summary,display);box.append(preview);
 display.addEventListener("click",event=>{if(event.target.closest("a"))event.preventDefault();});
 function update(){try{if(check.checked){display.innerHTML=renderMail(body.value).html;}else{display.textContent=body.value;display.style.whiteSpace="pre-wrap";}}catch{display.textContent="El mensaje excede el límite.";}body.maxLength=check.checked?4986:5000;}
 function button(label,fn){const b=document.createElement("button");b.type="button";b.textContent=label;b.style.cssText="min-height:44px;width:auto;flex:0 1 auto;padding:8px 12px";b.addEventListener("pointerdown",ev=>ev.preventDefault());b.onclick=()=>{if(body.disabled)return;fn();update();};row.append(b);}
 function insert(s){const a=body.selectionStart,b=body.selectionEnd;if(body.value.length-(b-a)+s.length>4986){display.textContent="El mensaje excede el límite.";preview.open=true;return;}body.setRangeText(s,a,b,"end");check.checked=true;preview.open=true;body.dispatchEvent(new Event("input"));body.focus();}
 function wrap(mark,placeholder){insert(mark+(body.value.slice(body.selectionStart,body.selectionEnd)||placeholder)+mark);}
 button("Negrita",()=>wrap("**","texto"));button("Cursiva",()=>wrap("_","texto"));button("Subrayado",()=>wrap("++","texto"));
 button("Lista",()=>insert("- "+(body.value.slice(body.selectionStart,body.selectionEnd)||"Elemento").replace(/\n/g,"\n- ")));
 button("Enlace",()=>insert("["+(body.value.slice(body.selectionStart,body.selectionEnd)||"Sitio web")+"](https://christianarleo.com)"));
 button("Firma",()=>{const sig="**Christian Gabriel Arleo**\n[christianarleo.com](https://christianarleo.com)";body.setSelectionRange(body.value.length,body.value.length);insert((body.value?"\n\n":"")+sig);preview.open=true;});
 const hint=document.createElement("small");hint.textContent="Seleccioná texto y aplicá formato. Editá la firma o el enlace en el mensaje. Revisá la vista previa antes de enviar.";box.append(hint);
 check.addEventListener("change",update);body.addEventListener("input",update);update();
 return {element:box,lock(value){box.disabled=value;},payload(){return {body:outgoingBody(body.value,check.checked),...(check.checked?{format:"cga-rich-v1"}:{})};}};
}
