// Scheduled-mail UI is available only after the server reports enabled.
export async function scheduleCall(sb,body){
 const {data,error}=await sb.functions.invoke("portfolio-crm-scheduled",{body});
 if(error||!data)throw Error("No se pudo confirmar la operación de programación.");
 return data;
}
export function localTimeValue(date){return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);}
export function parseScheduleTime(value,now=Date.now()){
 const date=new Date(value),ms=date.getTime();
 if(!Number.isFinite(ms)||localTimeValue(date)!==value||ms<now+120000||ms>now+30*86400000)throw Error("Elegí una fecha entre 2 minutos y 30 días desde ahora.");
 return date.toISOString();
}
export function askSchedule(initial=null){
 return new Promise(resolve=>{
  const d=document.createElement("dialog");d.className="cgaResourcePicker cgaScheduleDialog";d.setAttribute("aria-label","Programar correo");
  const title=document.createElement("h2");title.textContent="Programar envío";
  const hint=document.createElement("p");hint.textContent="El correo se enviará aunque cierres el navegador. Zona horaria: "+(Intl.DateTimeFormat().resolvedOptions().timeZone||"local");
  const label=document.createElement("label");label.textContent="Fecha y hora";const input=document.createElement("input");input.type="datetime-local";input.required=true;
  const next=new Date();next.setDate(next.getDate()+1);next.setHours(9,0,0,0);input.value=localTimeValue(initial?new Date(initial):next);label.append(input);
  const msg=document.createElement("p");msg.setAttribute("role","status");
  const footer=document.createElement("div");footer.className="cgaPickerFooter";const cancel=document.createElement("button"),ok=document.createElement("button");cancel.type=ok.type="button";cancel.textContent="Cancelar";ok.textContent="Confirmar fecha";ok.className="cgaPickerPrimary";footer.append(cancel,ok);d.append(title,hint,label,msg,footer);document.body.append(d);
  let result=null;cancel.onclick=()=>d.close();ok.onclick=()=>{try{result=parseScheduleTime(input.value);d.close();}catch(e){msg.textContent=e.message;}};
  d.addEventListener("close",()=>{d.remove();resolve(result);},{once:true});d.showModal();input.focus();
 });
}
