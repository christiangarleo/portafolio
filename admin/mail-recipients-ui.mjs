// Shared UI for both Comunicaciones and Solicitudes. Server remains authoritative.
const groups=["additional_to","cc","bcc"];
const labels={additional_to:"Más destinatarios (Para)",cc:"CC",bcc:"CCO"};
export function parseRecipientFields(fields,primary){
 const seen=new Set([String(primary||"").trim().toLowerCase()]);
 const out={};let total=1;
 for(const k of groups){
  const raw=fields[k]??"";
  if(typeof raw!=="string")throw Error("Revisá los destinatarios.");
  const values=raw.trim()?raw.split(",").map(x=>x.trim().toLowerCase()):[];
  out[k]=values.map(v=>{
   if(!v||v.length>254||/[\x00-\x1f\x7f]/u.test(v)||!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/u.test(v))throw Error("Usá direcciones válidas separadas por comas.");
   if(seen.has(v))throw Error("No repitas destinatarios entre Para, CC y CCO.");
   seen.add(v);if(++total>10)throw Error("Máximo 10 destinatarios por mensaje.");return v;
  }).sort();
 }
 return out;
}
export function hasRecipientExtras(extra){return groups.some(k=>extra[k].length>0)}
export function recipientConfirmation(primary,extra){
 return ["Para: "+[primary,...extra.additional_to].join(", "),...(extra.cc.length?["CC: "+extra.cc.join(", ")]:[]),...(extra.bcc.length?["CCO: "+extra.bcc.join(", ")]:[])].join("\n");
}
export async function mailRecipientCapability(sb){
 try{const {data,error}=await sb.functions.invoke("portfolio-crm-mail",{body:{action:"capabilities"}});return !error&&data?.status==="ok"&&data.multi_recipient===true;}catch{return false;}
}
export function createRecipientControls({makeNode,initial={},enabled=false,primary=()=>"",onChange=()=>{}}){
 const element=makeNode("div",undefined,"cgaRecipientFields"),actions=makeNode("div",undefined,"cgaRecipientActions");
 actions.setAttribute("role","group");actions.setAttribute("aria-label","Destinatarios adicionales");
 const controls={};let allowed=enabled,locked=false;
 for(const key of groups){
  const wrap=makeNode("div",undefined,"crmField cgaRecipientField"),lab=makeNode("label",labels[key]),input=makeNode("input");
  input.type="text";input.inputMode="email";input.autocomplete="off";input.spellcheck=false;input.maxLength=2540;
  input.placeholder="Direcciones separadas por comas";input.id="mail-recipient-"+crypto.randomUUID();lab.htmlFor=input.id;
  input.value=typeof initial[key]==="string"?initial[key]:"";
  const toggle=makeNode("button",key==="additional_to"?"Para +":labels[key],"cgaRecipientToggle");toggle.type="button";toggle.setAttribute("aria-controls",input.id);
  toggle.setAttribute("aria-label",labels[key]);wrap.append(lab,input);actions.append(toggle);element.append(wrap);
  wrap.hidden=!input.value.trim();toggle.setAttribute("aria-expanded",String(!wrap.hidden));
  toggle.addEventListener("click",()=>{if(!allowed||locked)return;if(!wrap.hidden&&input.value.trim()){input.focus();return;}wrap.hidden=!wrap.hidden;toggle.setAttribute("aria-expanded",String(!wrap.hidden));if(!wrap.hidden)input.focus();});
  input.addEventListener("input",()=>{sync();onChange();});controls[key]={wrap,input,toggle};
 }
 element.prepend(actions);const status=makeNode("small",undefined,"cgaRecipientStatus");status.setAttribute("role","status");element.append(status);
 const draftFields=()=>Object.fromEntries(groups.map(k=>[k,controls[k].input.value]));
 const hasInput=()=>Object.values(draftFields()).some(x=>x.trim());
 function sync(){element.hidden=!allowed&&!hasInput();actions.hidden=!allowed;for(const {wrap,input,toggle} of Object.values(controls)){toggle.disabled=locked||!allowed;input.disabled=locked||!allowed;if(input.value.trim()){wrap.hidden=false;toggle.setAttribute("aria-expanded","true");}}
 status.textContent=!allowed&&hasInput()?"Destinatarios conservados: envío bloqueado hasta que CC/CCO esté habilitado.":"";}
 function values(){if(!allowed&&hasInput())throw Error("CC/CCO no está habilitado. No se omitirá ningún destinatario.");return parseRecipientFields(draftFields(),primary());}
 sync();
 return {element,values,draftFields,hasInput,setEnabled(v){allowed=v===true;sync();},setDisabled(v){locked=v===true;sync();}};
}

export async function outboundRecipientText(sb,id){
 const {data,error}=await sb.rpc("cga_outbound_recipients",{p_message_id:id});
 if(error)throw Error("No se pudo consultar el detalle de destinatarios.");
 if(!data)return null;
 if(typeof data.recipient!=="string"||!groups.every(k=>Array.isArray(data[k])&&data[k].every(x=>typeof x==="string")))throw Error("Detalle inválido.");
 return recipientConfirmation(data.recipient,data);
}
