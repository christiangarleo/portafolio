import {normalizeMailCategoryIds} from "./mail-category-ui.mjs";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const actions=new Set(["read","unread","star","unstar","archive","unarchive","trash","restore"]);
export function groupMailboxItems(items){
 if(!Array.isArray(items)||!items.length||items.length>100)throw new TypeError("Seleccioná entre 1 y 100 mensajes.");
 const inbound=[],outbound=[],seen=new Set();
 for(const item of items){
  if(!item||!["inbound","outbound"].includes(item.direction)||typeof item.id!=="string"||!uuid.test(item.id))throw new TypeError("Selección de mensajes inválida.");
  const key=item.direction+":"+item.id;if(seen.has(key))throw new TypeError("No repitas mensajes.");seen.add(key);
  (item.direction==="inbound"?inbound:outbound).push(item.id);
 }
 return {inbound,outbound};
}
export function createMailboxService({sb}){
 if(!sb||typeof sb.rpc!=="function")throw new TypeError("Supabase client requerido.");
 async function list({view="received",account=null,category=null,unassigned=false,search="",limit=30,offset=0,grouped=false,threadKey=null}={}){
  if(typeof grouped!=="boolean"||(threadKey!==null&&(!grouped||typeof threadKey!=="string"||! /^(inbound|outbound):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(threadKey))))throw new TypeError("Conversación inválida.");
  const args={p_view:view,p_account:account,p_category:category,p_unassigned:unassigned===true,p_search:search||null,p_limit:limit,p_offset:offset};
  const {data,error}=await sb.rpc(grouped?"cga_mailbox_list_grouped":"cga_mailbox_list",grouped?{...args,p_grouped:true,p_thread_key:threadKey}:args);
  if(error||!data||!Array.isArray(data.items))throw Error("No se pudo consultar la bandeja de Comunicaciones.");
  return {items:data.items,total:Number(data.total)||0};
 }
 async function update(action,items){
  if(!actions.has(action))throw new TypeError("Acción de bandeja inválida.");
  const grouped=groupMailboxItems(items);
  if((action==="read"||action==="unread")&&grouped.outbound.length)throw new TypeError("Leer/no leído solo aplica a mensajes recibidos.");
  const {data,error}=await sb.rpc("cga_mailbox_update_states",{p_action:action,p_inbound_ids:grouped.inbound,p_outbound_ids:grouped.outbound});
  if(error||!data)throw Error(error?.message==="unresolved_delivery"?"El resultado de envío sigue sin resolverse; no se puede mover a papelera.":"No se pudo actualizar el estado de los mensajes.");
  return data;
 }
 async function classify(items,categories,allowedCategories){
  const grouped=groupMailboxItems(items);
  const ids=normalizeMailCategoryIds(categories,{allowed:allowedCategories,min:grouped.outbound.length?1:0,max:3});
  const {data,error}=await sb.rpc("cga_mailbox_set_categories",{p_inbound_ids:grouped.inbound,p_outbound_ids:grouped.outbound,p_categories:ids});
  if(error||!data)throw Error("No se pudo guardar la clasificación de los mensajes.");
  return data;
 }
 async function listCategories(){
  const {data,error}=await sb.from("portfolio_crm_mail_categories").select("category_id,name,sort_order").eq("active",true).order("sort_order",{ascending:true});
  if(error||!Array.isArray(data)||!data.length)throw Error("No se pudo cargar el catálogo de categorías.");
  return data;
 }
 async function thread(direction,id,limit=50){
  if(!["inbound","outbound"].includes(direction)||typeof id!=="string"||!uuid.test(id)||!Number.isInteger(limit)||limit<1||limit>100)throw new TypeError("Conversación inválida.");
  const {data,error}=await sb.rpc("cga_mailbox_thread",{p_direction:direction,p_message_id:id,p_limit:limit});
  if(error||!data||!Array.isArray(data.items)||!Number.isInteger(data.total)||data.total<data.items.length||data.items.length>limit)throw Error("No se pudo consultar la conversación.");
  return data;
 }
 return {list,update,classify,listCategories,thread};
}
