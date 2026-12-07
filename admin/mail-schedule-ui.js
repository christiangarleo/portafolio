// Schedule timestamps are always transmitted as UTC instants. The selected
// IANA timezone is an input/display preference for this dialog, not a new queue.
export async function scheduleCall(sb,body){
 const {data,error}=await sb.functions.invoke("portfolio-crm-scheduled",{body});
 if(error||!data)throw Error("No se pudo confirmar la operación de programación.");
 return data;
}
const localZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC";
const formatter=zone=>new Intl.DateTimeFormat("en-CA",{timeZone:zone,calendar:"gregory",numberingSystem:"latn",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
export function zonedTimeValue(date,zone=localZone()){
 const parts=Object.fromEntries(formatter(zone).formatToParts(date).map(x=>[x.type,x.value]));
 return parts.year+"-"+parts.month+"-"+parts.day+"T"+parts.hour+":"+parts.minute;
}
export function localTimeValue(date){return zonedTimeValue(date);}
export function resolveWallTime(value,zone){
 if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))throw Error("Fecha u hora inválida.");
 const target=Date.parse(value+":00Z");
 if(!Number.isFinite(target)||new Date(target).toISOString().slice(0,16)!==value)throw Error("Fecha u hora inválida.");
 // Enumerate offsets near the desired instant, including both sides of DST.
 const offsets=new Set();
 for(const hours of [-48,-24,-12,0,12,24,48]){
  const t=target+hours*3600000,wall=Date.parse(zonedTimeValue(new Date(t),zone)+":00Z");offsets.add(wall-t);
 }
 const matches=[...offsets].map(offset=>target-offset).filter(t=>zonedTimeValue(new Date(t),zone)===value);
 if(matches.length!==1)throw Error(matches.length?"La hora es ambigua por cambio de horario. Elegí otra.":"La hora no existe en esta zona horaria.");
 return matches[0];
}
export function parseScheduleTime(value,now=Date.now(),zone=localZone()){
 const ms=resolveWallTime(value,zone);
 if(ms<now+120000||ms>now+30*86400000)throw Error("Elegí una fecha entre 2 minutos y 30 días desde ahora.");
 return new Date(ms).toISOString();
}
export function schedulePreset(kind,now=Date.now(),zone=localZone()){
 if(kind==="hour")return zonedTimeValue(new Date(Math.ceil((now+3600000)/60000)*60000),zone);
 const date=zonedTimeValue(new Date(now),zone).slice(0,10);
 const wall=new Date(date+"T09:00:00Z");
 wall.setUTCDate(wall.getUTCDate()+1);
 if(kind==="weekday")while([0,6].includes(wall.getUTCDay()))wall.setUTCDate(wall.getUTCDate()+1);
 else if(kind!=="tomorrow")throw Error("Horario preestablecido inválido.");
 return wall.toISOString().slice(0,16);
}
export function askSchedule(initial=null){
 return new Promise(resolve=>{
  const d=document.createElement("dialog");d.className="cgaResourcePicker cgaScheduleDialog";d.setAttribute("aria-label","Programar correo");
  const title=document.createElement("h2");title.textContent="Programar envío";
  const hint=document.createElement("p");hint.textContent="La cola procesa el correo aunque cierres el navegador.";
  const zoneLabel=document.createElement("label");zoneLabel.textContent="Zona horaria";const zones=document.createElement("select");zones.setAttribute("aria-label","Zona horaria");
  const local=localZone(),choices=[...new Set([local,"America/Lima","America/Argentina/Buenos_Aires","America/New_York","Europe/Madrid","UTC",...(typeof Intl.supportedValuesOf==="function"?Intl.supportedValuesOf("timeZone"):[])])];
  for(const zone of choices)zones.append(new Option(zone,zone));zones.value=local;zoneLabel.append(zones);
  const label=document.createElement("label");label.textContent="Fecha y hora";const input=document.createElement("input");input.type="datetime-local";input.required=true;
  input.value=initial?zonedTimeValue(new Date(initial),local):schedulePreset("tomorrow",Date.now(),local);label.append(input);
  const presets=document.createElement("div");presets.className="cgaSchedulePresets";
  for(const [kind,text] of [["hour","En 1 hora"],["tomorrow","Mañana, 09:00"],["weekday","Próximo día hábil, 09:00"]]){
   const b=document.createElement("button");b.type="button";b.textContent=text;b.onclick=()=>{try{input.value=schedulePreset(kind,Date.now(),zones.value);msg.textContent="";}catch(e){msg.textContent=e.message;}};presets.append(b);
  }
  const msg=document.createElement("p");msg.setAttribute("role","status");
  let previousZone=local;zones.onchange=()=>{try{const instant=resolveWallTime(input.value,previousZone);input.value=zonedTimeValue(new Date(instant),zones.value);msg.textContent="";}catch(e){msg.textContent="Revisá la fecha y hora en la zona elegida.";}previousZone=zones.value;};
  const footer=document.createElement("div");footer.className="cgaPickerFooter";const cancel=document.createElement("button"),ok=document.createElement("button");cancel.type=ok.type="button";cancel.textContent="Cancelar";ok.textContent="Confirmar fecha";ok.className="cgaPickerPrimary";footer.append(cancel,ok);d.append(title,hint,zoneLabel,presets,label,msg,footer);document.body.append(d);
  let result=null;cancel.onclick=()=>d.close();ok.onclick=()=>{try{result=parseScheduleTime(input.value,Date.now(),zones.value);d.close();}catch(e){msg.textContent=e.message;}};
  d.addEventListener("close",()=>{d.remove();resolve(result);},{once:true});d.showModal();zones.focus();
 });
}
