export async function loadMailCategories(sb){
 const {data,error}=await sb.from("portfolio_crm_mail_categories").select("category_id,name,sort_order").eq("active",true).order("sort_order",{ascending:true});
 if(error||!Array.isArray(data)||!data.length)throw Error("No se pudo cargar el catálogo de categorías.");
 return data.filter(x=>typeof x.category_id==="string"&&typeof x.name==="string").sort((a,b)=>a.sort_order-b.sort_order);
}
export function normalizeMailCategoryIds(value,{allowed=[],min=1,max=3}={}){
 if(!Array.isArray(value)||value.length<min||value.length>max)throw new TypeError("Seleccioná entre "+min+" y "+max+" categorías.");
 const ids=new Set(allowed.map(x=>typeof x==="string"?x:x.category_id));
 const seen=new Set();
 for(const id of value){
  if(typeof id!=="string"||!ids.has(id)||seen.has(id))throw new TypeError("Categoría inválida o repetida.");
  seen.add(id);
 }
 return [...seen];
}
export function createMailCategoryPicker({makeNode,categories,initial=["general"],min=1,max=3,label="Clasificación interna",hint="Solo organiza el CRM; no se incluye en el correo."}){
 if(typeof makeNode!=="function"||!Array.isArray(categories)||!categories.length)throw Error("Catálogo de categorías no disponible.");
 const allowed=categories.map(x=>x.category_id),root=makeNode("fieldset",undefined,"cgaMailCategoryPicker"),legend=makeNode("legend",label),help=makeNode("small",hint,"cgaMailCategoryHint"),buttons=new Map();
 let selected=new Set();
 function setValue(value){
  const normalized=normalizeMailCategoryIds(value,{allowed,min:0,max});
  if(normalized.length<min)throw new TypeError("Seleccioná al menos una categoría.");
  selected=new Set(normalized);render();
 }
 function value(){return categories.filter(x=>selected.has(x.category_id)).map(x=>x.category_id);}
 function valid(){return selected.size>=min&&selected.size<=max&&[...selected].every(x=>allowed.includes(x));}
 function render(){
  for(const item of categories){const b=buttons.get(item.category_id);const active=selected.has(item.category_id);b.setAttribute("aria-pressed",String(active));b.disabled=disabled||(!active&&selected.size>=max);}
  help.textContent=hint+" "+selected.size+"/"+max;
 }
 let disabled=false;
 for(const item of categories){const b=makeNode("button",item.name,"cgaMailCategoryChip");b.type="button";b.setAttribute("aria-pressed","false");b.addEventListener("click",()=>{if(disabled)return;if(selected.has(item.category_id))selected.delete(item.category_id);else if(selected.size<max)selected.add(item.category_id);render();root.dispatchEvent(new Event("change",{bubbles:true}));});buttons.set(item.category_id,b);root.append(b);}
 root.prepend(legend);root.append(help);
 const initialAllowed=Array.isArray(initial)?initial.filter(x=>allowed.includes(x)):[];
 if(initialAllowed.length){selected=new Set(initialAllowed.slice(0,max));}
 else if(min>0){const fallback=categories.find(x=>x.category_id==="general")||categories[0];selected.add(fallback.category_id);}
 function setDisabled(value){disabled=value===true;render();}
 render();
 return {element:root,value,valid,setValue,setDisabled};
}
