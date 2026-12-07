import {test} from "node:test";
import assert from "node:assert/strict";
import {createMailboxService,groupMailboxItems,normalizePersonalMailTags,validateMailboxPreferences} from "../admin/mailbox-state.mjs";
import {normalizeMailCategoryIds} from "../admin/mail-category-ui.mjs";
const inId="10000000-0000-4000-8000-000000000001",outId="20000000-0000-4000-8000-000000000002";
test("mailbox selection groups inbound and outbound ids and rejects invalid or duplicate rows",()=>{
 assert.deepEqual(groupMailboxItems([{direction:"inbound",id:inId},{direction:"outbound",id:outId}]),{inbound:[inId],outbound:[outId]});
 assert.throws(()=>groupMailboxItems([{direction:"other",id:inId}]));
 assert.throws(()=>groupMailboxItems([{direction:"inbound",id:inId},{direction:"inbound",id:inId}]));
});
test("category ids are limited to the server catalog and one to three selections",()=>{
 const allowed=["clientes","general","prospectos"];
 assert.deepEqual(normalizeMailCategoryIds(["general","clientes"],{allowed}),["general","clientes"]);
 assert.deepEqual(normalizeMailCategoryIds([],{allowed,min:0}),[]);
 assert.throws(()=>normalizeMailCategoryIds(["unknown"],{allowed}));
 assert.throws(()=>normalizeMailCategoryIds(["general","general"],{allowed}));
 assert.throws(()=>normalizeMailCategoryIds(["clientes","general","prospectos","alertas"],{allowed:[...allowed,"alertas"]}));
});
test("mailbox service sends server filters and atomically groups state/classification operations",async()=>{
 const calls=[];
 const sb={rpc:async(name,args)=>{calls.push({name,args});return {data:name==="cga_mailbox_list"?{items:[],total:0}:{updated:2},error:null};},from:()=>({select(){return this;},eq(){return this;},order:async()=>({data:[{category_id:"general",name:"General",sort_order:50}],error:null})})};
 const service=createMailboxService({sb});
 assert.deepEqual(await service.list({view:"starred",account:"hola@christianarleo.com",category:"general",search:"brief",limit:20,offset:40}),{items:[],total:0});
 await service.update("archive",[{direction:"inbound",id:inId},{direction:"outbound",id:outId}]);
 await service.classify([{direction:"inbound",id:inId},{direction:"outbound",id:outId}],["general"],["general"]);
 assert.equal(calls[0].name,"cga_mailbox_list");assert.equal(calls[0].args.p_view,"starred");assert.equal(calls[0].args.p_offset,40);
 assert.deepEqual(calls[1].args.p_inbound_ids,[inId]);assert.deepEqual(calls[1].args.p_outbound_ids,[outId]);
 assert.deepEqual(calls[2].args.p_categories,["general"]);
 await assert.rejects(()=>service.update("read",[{direction:"outbound",id:outId}]));
});

test("personal tags normalize and reject invalid, duplicate or oversized values",()=>{
 assert.deepEqual(normalizePersonalMailTags([" Seguimiento ","Crédito"]),["Seguimiento","Crédito"]);
 assert.deepEqual(normalizePersonalMailTags([]),[]);
 assert.throws(()=>normalizePersonalMailTags(["Foo","foo"]));
 assert.throws(()=>normalizePersonalMailTags(["a,b"]));
 assert.throws(()=>normalizePersonalMailTags(["a".repeat(33)]));
 assert.throws(()=>normalizePersonalMailTags(Array.from({length:9},(_,i)=>"tag"+i)));
});
test("personal tags use independent RPCs and server-side filters",async()=>{
 const calls=[];const service=createMailboxService({sb:{rpc:async(name,args)=>{calls.push({name,args});return {data:name==="cga_mailbox_list_personal"?{items:[],total:0}:name==="cga_mailbox_personal_tag_catalog"?["Seguimiento"]:{tags:args.p_tags}};}}});
 assert.deepEqual(await service.listPersonalTags(),["Seguimiento"]);
 assert.deepEqual(await service.setPersonalTags({direction:"inbound",id:inId},["Seguimiento"]),["Seguimiento"]);
 await service.list({personal:true,tag:"Seguimiento",grouped:true});
 assert.equal(calls[1].name,"cga_mailbox_set_personal_tags");assert.equal(calls[2].name,"cga_mailbox_list_personal");assert.equal(calls[2].args.p_tag,"Seguimiento");assert.equal(calls[2].args.p_grouped,true);
 await assert.rejects(()=>service.list({tag:"Seguimiento"}));
});

test("mailbox preferences allow only supported safe presentation options",()=>{
 assert.deepEqual(validateMailboxPreferences({page_size:20,grouped:true,shortcuts_enabled:false,ignored:"extra"}),{page_size:20,grouped:true,shortcuts_enabled:false});
 assert.throws(()=>validateMailboxPreferences({page_size:100,grouped:true,shortcuts_enabled:false}));
 assert.throws(()=>validateMailboxPreferences({page_size:30,grouped:"true",shortcuts_enabled:false}));
});
test("preferences use owner-scoped RPC with strict values",async()=>{
 const calls=[];const service=createMailboxService({sb:{rpc:async(name,args)=>{calls.push({name,args});return {data:name==="cga_mailbox_get_preferences"?{page_size:30,grouped:false,shortcuts_enabled:false}:{page_size:args.p_page_size,grouped:args.p_grouped,shortcuts_enabled:args.p_shortcuts_enabled}};}}});
 assert.equal((await service.getPreferences()).page_size,30);
 assert.deepEqual(await service.savePreferences({page_size:50,grouped:true,shortcuts_enabled:true}),{page_size:50,grouped:true,shortcuts_enabled:true});
 assert.deepEqual(calls[1].args,{p_page_size:50,p_grouped:true,p_shortcuts_enabled:true});
 await assert.rejects(()=>service.savePreferences({page_size:0,grouped:true,shortcuts_enabled:true}));
});
