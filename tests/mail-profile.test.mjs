import test from "node:test";
import assert from "node:assert/strict";
import {defaultProfile,validateProfile,validateName,createProfileStore,PROFILE_ACCOUNTS} from "../admin/mail-profile.mjs";
test("independent names, fixed addresses, safe names and bounded raster data",()=>{
 const p={...defaultProfile(),name_hola:"Christian Arleo",name_correo:"C. Arleo",default_sender:PROFILE_ACCOUNTS[1],photo:"data:image/jpeg;base64,/9j/AA=="};
 assert.deepEqual(validateProfile(p),p);
 assert.equal(validateName("  José Arleo  "),"José Arleo");
 for(const name of ["", "X\r\nBcc: test@example.com","Name <x@y.com>","x".repeat(81)])assert.throws(()=>validateName(name));
 for(const photo of ["https://example.com/x","data:image/svg+xml;base64,AAAA","data:image/jpeg;base64,/9j/"+"A".repeat(150001)])assert.throws(()=>validateProfile({...p,photo}));
 assert.throws(()=>validateProfile({...p,default_sender:"other@example.com"}));
 assert.equal(validateProfile({...p,photo:null}).photo,null);
});
test("persistence, CAS conflict, photo removal and account isolation",async()=>{
 let id="a",row=null;
 const sb={from(){let type="read",payload=null,filters={};const q={select(){return q;},eq(k,v){filters[k]=v;return q;},insert(v){type="insert";payload=v;return q;},update(v){type="update";payload=v;return q;},async maybeSingle(){if(type==="insert"){if(row)return {error:true};row=payload;}else if(type==="update"){if(!row||row.user_id!==filters.user_id||row.revision!==filters.revision)return {data:null};row={...row,...payload};}return {data:row&&(!filters.user_id||row.user_id===filters.user_id)?row:null};}};return q;}};
 const store=createProfileStore({sb,actor:()=>id});
 const initial=await store.load();assert.equal(initial.revision,null);
 const first=await store.save({...initial.value,name_hola:"Otro Nombre",default_sender:PROFILE_ACCOUNTS[1],photo:"data:image/jpeg;base64,/9j/AA=="},null);
 assert.equal(await store.preferredSender(),PROFILE_ACCOUNTS[1]);
 assert.deepEqual(await store.load(),first);
 const second=await store.save({...first.value,photo:null},first.revision);assert.equal(second.value.photo,null);
 await assert.rejects(store.save(first.value,first.revision),/Guardado no confirmado/);
 id="b";store.reset();assert.equal((await store.load()).revision,null);
 id=null;store.reset();await assert.rejects(store.load(),/sesión cambió/);
});
