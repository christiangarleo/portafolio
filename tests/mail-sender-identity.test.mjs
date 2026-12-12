import test from "node:test";
import assert from "node:assert/strict";
import {readSenderName,formatProfileFrom} from "../supabase/functions/portfolio-crm-mail/sender-identity.mjs";
import {deliverMail} from "../supabase/functions/portfolio-crm-mail/delivery.mjs";
const hola="hola@christianarleo.com",correo="correo@christianarleo.com";
test("read own identity field only, validate address and display name",async()=>{
 let queried;
 const db={from(table){assert.equal(table,"cga_mail_profiles");return {select(field){queried=field;return this;},eq(k,v){assert.equal(k,"user_id");assert.equal(v,"owner");return this;},async maybeSingle(){return {data:{name_hola:"José Arleo",name_correo:"C. Arleo"}};}};}};
 assert.equal(await readSenderName(db,"owner",hola),"José Arleo");assert.equal(queried,"name_hola");
 assert.equal(await readSenderName(db,"owner",correo),"C. Arleo");assert.equal(queried,"name_correo");
 assert.equal(formatProfileFrom("José Arleo",hola),'"José Arleo" <'+hola+'>');
 assert.throws(()=>formatProfileFrom("X\r\nBcc: y@example.invalid",hola));
 assert.throws(()=>formatProfileFrom("X","bad@example.invalid"));
 await assert.rejects(readSenderName(db,"owner","bad@example.invalid"));
});
test("shared delivery applies profile name without replacing reserved sender, fails before reserve when lookup fails",async()=>{
 const id="00000000-0000-4000-8000-000000000011",user={id:"owner"},input={id,context:"general",recipient:"test@example.invalid",sender:correo,subject:"QA",body:"Fixture"};
 const reply=(http,data)=>({http,...data});let sent,called=0;
 const db={rpc:async()=>{called++;return {data:{status:"reserved",sender:correo,recipient:input.recipient}};},from:()=>({update:()=>({eq(){return this;},select(){return this;},maybeSingle:async()=>({data:{id}})})})};
 const fetcher=async(_u,o)=>{sent=JSON.parse(o.body);return {ok:true,status:200,json:async()=>({id:"fixture"})};};
 const r=await deliverMail({db,user,input,reply,key:"fixture",fetcher,loadSenderName:async(a,s)=>{assert.equal(a,user.id);assert.equal(s,correo);return "José Arleo";}});
 assert.equal(r.status,"accepted");assert.equal(sent.from,'"José Arleo" <'+correo+'>');assert.equal(sent.reply_to,correo);assert.equal(called,1);
 const fail=await deliverMail({db,user,input,reply,key:"fixture",fetcher,loadSenderName:async()=>{throw Error("offline");}});
 assert.equal(fail.status,"storage_unavailable");assert.equal(called,1);
});
