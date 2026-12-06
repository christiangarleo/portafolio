import {test} from "node:test";
import assert from "node:assert/strict";
import {createMailboxService,groupMailboxItems} from "../admin/mailbox-state.mjs";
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
