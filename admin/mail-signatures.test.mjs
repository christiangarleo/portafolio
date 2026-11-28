import assert from "node:assert/strict";import {readFile} from "node:fs/promises";
const s=await readFile(new URL("./mail-signatures.js",import.meta.url),"utf8");
const {SIGNATURE_KEY,emptySignatures,validateSignatures,editSignature,removeSignature,createSignatureStore}=await import("data:text/javascript;base64,"+Buffer.from(s).toString("base64"));
const accounts=["hola","correo"],id="00000000-0000-4000-8000-000000000001",id2="00000000-0000-4000-8000-000000000002";
const first={id,name:"Profesional",account:"hola",body:"**Nombre**"},second={id:id2,name:"Otro",account:"correo",body:"Contacto"};
let n=0;async function check(name,fn){await fn();n++;console.log("PASS "+name);}
await check("default scoped to account",()=>{const v=editSignature(emptySignatures(),first,true,accounts);assert.equal(v.defaults.hola,id);assert.equal(v.defaults.correo,undefined);});
await check("moving signature clears former default",()=>{let v=editSignature(emptySignatures(),first,true,accounts);v=editSignature(v,{...first,account:"correo"},true,accounts);assert.equal(v.defaults.hola,undefined);assert.equal(v.defaults.correo,id);});
await check("foreign default rejected",()=>assert.throws(()=>validateSignatures({version:1,items:[first],defaults:{correo:id}},accounts)));
await check("delete removes default",()=>{let v=editSignature(emptySignatures(),first,true,accounts);v=removeSignature(v,id,accounts);assert.deepEqual(v,emptySignatures());});
await check("body size and control chars rejected",()=>{assert.throws(()=>editSignature(emptySignatures(),{...first,body:"x".repeat(601)},false,accounts));assert.throws(()=>editSignature(emptySignatures(),{...first,body:"a\u0000b"},false,accounts));});
await check("total UTF8 byte limit enforced",()=>{let v=editSignature(emptySignatures(),{...first,body:"漢".repeat(400)},false,accounts);assert.throws(()=>editSignature(v,{...second,body:"漢".repeat(400)},false,accounts));});
let actor="qa",metadata={other:"kept"},writes=0;
const auth={getUser:async()=>({data:{user:{id:actor,user_metadata:structuredClone(metadata)}}}),updateUser:async({data})=>{writes++;metadata={...metadata,...structuredClone(data)};return {data:{user:{id:actor,user_metadata:structuredClone(metadata)}}};}};
let store=createSignatureStore({auth,actor:()=>actor,accounts});
await check("save and read back persistent preference",async()=>{await store.refresh();const old=store.snapshot();await store.save(editSignature(old,first,true,accounts),old);assert.equal(metadata.other,"kept");assert.equal(store.snapshot().defaults.hola,id);store.reset();await store.refresh();assert.equal(store.snapshot().defaults.hola,id);});
await check("stale snapshot rejected without write",async()=>{const old=store.snapshot();metadata[SIGNATURE_KEY]=editSignature(old,second,true,accounts);await assert.rejects(store.save(removeSignature(old,id,accounts),old),/otra sesión/);assert.equal(writes,1);});
await check("logged out cannot save",async()=>{const old=store.snapshot();actor=null;store.reset();await assert.rejects(store.save(old,old));assert.equal(writes,1);assert.deepEqual(store.snapshot(),emptySignatures());});
console.log(JSON.stringify({passes:n,failures:0,scope:"synthetic Auth adapter, no live user metadata"}));
