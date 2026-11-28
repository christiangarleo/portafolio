import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const source=await readFile(new URL("../admin/mail-format.js",import.meta.url),"utf8");
const server=await readFile(new URL("../supabase/functions/portfolio-crm-mail/mail-format.js",import.meta.url),"utf8");
assert.equal(source,server);
const {renderMail,outgoingBody,decodeOutgoing,sentText,PREFIX}=await import("data:text/javascript;base64,"+Buffer.from(source).toString("base64"));
let count=0;function check(name,fn){fn();console.log("PASS "+name);count++;}
check("plain unchanged",()=>assert.deepEqual(decodeOutgoing("Hola",undefined),{text:"Hola"}));
check("rich body bound to reservation",()=>{const body=outgoingBody("**Hola**",true);assert.equal(body,PREFIX+"**Hola**");assert.equal(decodeOutgoing(body,"cga-rich-v1").text,"Hola");});
check("rich render",()=>{const out=decodeOutgoing(outgoingBody("**Negrita** _cursiva_ ++subrayado++\n- uno\n- dos\n[Web](https://christianarleo.com)",true),"cga-rich-v1");for(const tag of ["<strong>","<em>","<u>","<ul","<li>","<a href="])assert(out.html.includes(tag));assert(!out.text.includes("**"));});
check("HTML injection escaped",()=>{const x=renderMail('<img src=x onerror=alert(1)>\n**<script>alert(1)</script>**');assert(!x.html.includes("<img"));assert(!x.html.includes("<script>"));assert(x.html.includes("&lt;img"));});
check("javascript and credential links rejected",()=>{const x=renderMail("[x](javascript:alert(1)) [x](https://user:pass@example.com)");assert(!x.html.includes("<a href="));});
check("URL escaping",()=>{const x=renderMail("[x](https://example.com/?a=1&b=2)");assert(x.html.includes("&amp;b=2"));});
check("marker requires explicit format",()=>assert.throws(()=>decodeOutgoing(PREFIX+"Hola",undefined)));
check("format requires marker",()=>assert.throws(()=>decodeOutgoing("Hola","cga-rich-v1")));
check("limit includes marker",()=>assert.throws(()=>outgoingBody("x".repeat(5000),true)));
check("sent text strips only rich marker",()=>assert.equal(sentText(PREFIX+"**Hola**"),"Hola"));
console.log(JSON.stringify({passes:count,failures:0}));
