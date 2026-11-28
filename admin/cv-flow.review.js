// Prepared client integration. Production transport intentionally absent.
export const cvTransport=null;
const MAX=31457280,UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const results=new Set(["reserved","registered","unknown","object_missing","object_present","bytes_pending_metadata","main_conflict","association_conflict","archived","expired","content_mismatch","quarantine","scan_unavailable","document_missing_object","intent_missing","conflict","busy"]);
export function createCVFlow({transport,session}){
 let pending=new Map(),busy=false,epoch=0;
 function assertSession(start){const now=session();if(!now||now!==start)throw Error("Sesión no disponible. Consultá el estado antes de continuar.");}
 function result(value){if(!value||!results.has(value.status))return {status:"unknown"};return value;}
 function settle(id,out){if(out.status==="registered"){if(out.id!==undefined&&out.id!==id)return {status:"unknown"};for(const [slot,op] of pending)if(op.id===id)pending.delete(slot);}return out;}
 async function run(work){if(busy)throw Error("Ya hay una operación documental activa.");const actor=session(),g=epoch;if(!actor||!transport)throw Error("Recuperación documental no habilitada.");busy=true;const guard=()=>{assertSession(actor);if(g!==epoch)throw Error("Sesión modificada.");};try{guard();const out=await work(guard);guard();return out;}finally{busy=false;}}
 async function fingerprint(file){if(!file||file.size<1024||file.size>MAX||!file.name.toLowerCase().endsWith(".pdf"))throw Error("Seleccioná un PDF de 1 KB a 30 MB.");const bytes=await file.arrayBuffer();if(new TextDecoder().decode(bytes.slice(0,5))!=="%PDF-")throw Error("El archivo no parece ser PDF.");const sha256=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),v=>v.toString(16).padStart(2,"0")).join("");return {byte_size:file.size,sha256,original_filename:file.name};}
 async function submit(slot,file,fields){return run(async guard=>{
  const payload={...fields,...await fingerprint(file)};guard();
  const key=JSON.stringify(payload),prior=pending.get(slot);
  if(prior&&prior.key!==key)throw Error("Hay una carga pendiente. Consultá su estado antes de iniciar otra.");
  const op=prior||{id:crypto.randomUUID(),key};pending.set(slot,op);
  let reserved;try{reserved=result(await transport.reserve({...payload,id:op.id}));}catch{return {status:"unknown",id:op.id};}guard();
  if(reserved.status==="registered"&&reserved.id===op.id){pending.delete(slot);return reserved;}
  if(reserved.status!=="reserved"||reserved.id!==op.id)return {status:"unknown",id:op.id};
  let state;try{state=result(await transport.status(op.id));}catch{return {status:"unknown",id:op.id};}guard();
  if(state.status==="registered"){pending.delete(slot);return {...state,id:op.id};}
  if(state.status!=="object_missing")return {...state,id:op.id};
  let outcome;try{outcome=result(await transport.upload(op.id,file));}catch{return {status:"unknown",id:op.id};}guard();
  outcome=settle(op.id,outcome);
  return {...outcome,id:op.id};
 });}
 async function resume(id,file){if(!UUID.test(id))throw Error("Operación inválida.");return run(async guard=>{const state=result(await transport.status(id));guard();if(state.status!=="object_missing")return settle(id,state);const f=await fingerprint(file);guard();if(f.byte_size!==state.byte_size||f.sha256!==state.sha256)return {status:"content_mismatch"};const out=result(await transport.upload(id,file));guard();return settle(id,out);});}
 async function recover(id){if(!UUID.test(id))throw Error("Operación inválida.");return run(async guard=>{const state=result(await transport.status(id));guard();if(!["object_present","bytes_pending_metadata"].includes(state.status))return settle(id,state);const out=result(await transport.recover(id));guard();return settle(id,out);});}
 return {enabled:!!transport,isBusy:()=>busy,reset(){++epoch;pending.clear();},submit,resume,recover,list:()=>run(async()=>{const rows=await transport.list();if(!Array.isArray(rows))throw Error("No se pudieron consultar las cargas.");return rows.filter(x=>typeof x.id==="string"&&UUID.test(x.id)).slice(0,100);}),status:id=>run(async guard=>{if(!UUID.test(id))throw Error("Operación inválida.");const out=result(await transport.status(id));guard();return settle(id,out);})};
}
export function cvOutcomeMessage(s){return ({registered:"CV guardado.",unknown:"Resultado incierto. Consultá Cargas pendientes antes de repetir.",object_missing:"Falta cargar el PDF. Reanudá desde Cargas pendientes.",object_present:"Archivo guardado. Recuperá el registro desde Cargas pendientes.",bytes_pending_metadata:"Archivo pendiente de reconciliación.",main_conflict:"Cambió el CV principal. Revisá la operación.",association_conflict:"Cambió la asociación. Revisá la operación.",content_mismatch:"El PDF no coincide con la carga original.",scan_unavailable:"Análisis de seguridad no disponible.",quarantine:"Archivo rechazado por seguridad.",document_missing_object:"Falta el archivo registrado.",archived:"Documento archivado.",expired:"Documento vencido.",intent_missing:"Operación no encontrada."})[s]||"Operación no confirmada. Consultá su estado.";}
