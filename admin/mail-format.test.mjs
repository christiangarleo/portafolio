import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const source=await readFile(new URL("../admin/mail-format.js",import.meta.url),"utf8");
const server=await readFile(new URL("../supabase/functions/portfolio-crm-mail/mail-format.js",import.meta.url),"utf8");
assert.equal(source,server);
const {renderMail,outgoingBody,decodeOutgoing,sentText,PREFIX,PREFIX_V2,MAIL_FONTS,MAIL_SIZES,validateRichV2,outgoingRichV2,renderRichV2}=await import("data:text/javascript;base64,"+Buffer.from(source).toString("base64"));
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

const doc=(r,k="p",extra={})=>({v:2,b:[{k,...extra,r}]});
const encode=d=>outgoingRichV2(d),decode=d=>decodeOutgoing(encode(d),"cga-rich-v2");
check("V2 simultaneous marks and exact plain alternative",()=>{const x=decode(doc([["Hola",{m:15}]]));for(const tag of ["<strong>","<em>","<u>","<s>"])assert(x.html.includes(tag));assert.equal(x.text,"Hola");});
check("V2 all approved fonts and four sizes",()=>{assert.equal(Object.keys(MAIL_FONTS).length,11);assert.equal(Object.keys(MAIL_SIZES).length,4);for(const f of Object.keys(MAIL_FONTS))for(const z of Object.keys(MAIL_SIZES)){const x=decode(doc([["Hola",{f,z}]]));assert(x.html.includes("font-family:"+MAIL_FONTS[f]));assert(x.html.includes("font-size:"+MAIL_SIZES[z]+"px"));}});
check("V2 color and highlight canonicalized",()=>{const x=decode(doc([["Color",{c:"#E5007D",h:"#F6DB0E"}]]));assert(x.html.includes("color:#e5007d"));assert(x.html.includes("background-color:#f6db0e"));});
check("V2 four alignments and controlled indent",()=>{for(const a of ["left","center","right","justify"])assert(decode(doc([["A"]],"p",{a,i:2})).html.includes("text-align:"+a+";white-space:pre-wrap;padding-left:48px"));});
check("V2 list grouping and quote",()=>{const x=decode({v:2,b:[{k:"ul",r:[["uno"]]},{k:"ul",r:[["dos"]]},{k:"q",r:[["cita"]]},{k:"ol",r:[["tres"]]},{k:"ol",r:[["cuatro"]]}]});assert.equal((x.html.match(/<ul /g)||[]).length,1);assert.equal((x.html.match(/<ol /g)||[]).length,1);assert(x.html.includes("<blockquote"));assert.equal(x.text,"- uno\n- dos\n> cita\n1. tres\n2. cuatro");});
check("V2 safe composed link and fallback",()=>{const x=decode(doc([["Web",{m:1,l:"https://example.com/?a=1&b=2"}]]));assert(x.html.includes("<strong>Web</strong>"));assert(x.html.includes("&amp;b=2"));assert.equal(x.text,"Web (https://example.com/?a=1&b=2)");});
check("V2 chosen link color is preserved",()=>{const x=decode(doc([["Web",{c:"#E5007D",l:"https://example.com"}]]));assert(x.html.includes('style="color:#e5007d;text-decoration:underline"'));});
check("V2 raw markup is escaped",()=>{const x=decode(doc([['<img src=x onerror=alert(1)><script>alert(1)</script>']]));assert(!x.html.includes("<img"));assert(!x.html.includes("<script>"));assert(x.html.includes("&lt;img"));});
check("V2 script/data/http/credential links blocked",()=>{for(const l of ["javascript:alert(1)","data:text/html,x","http://example.com","https://user:pass@example.com"])assert.throws(()=>encode(doc([["X",{l}]])));});
check("V2 arbitrary CSS and injected colors blocked",()=>{for(const s of [{f:"url(https://example.com)"},{z:"100vw"},{c:"#fff;position:fixed"},{h:"red"},{style:"background:url(x)"},{m:16}])assert.throws(()=>encode(doc([["X",s]])));});
check("V2 prototype keys and unknown fields blocked",()=>{for(const x of [JSON.parse('{"v":2,"b":[{"k":"p","r":[["X",{"__proto__":{}}]]}]}'),doc([["X"]],"img"),doc([["X"]],"p",{html:"<img>"}),doc([["X"]],"p",{i:5}),doc([["X"]],"p",{a:"fixed"})])assert.throws(()=>encode(x));});
check("V2 input bounds and empty/control text rejected",()=>{for(const x of [doc([[" "]]),doc([["x\nz"]]),doc([["x".repeat(5000)]]),{v:2,b:Array.from({length:181},()=>({k:"p",r:[["x"]]}))},doc(Array.from({length:241},()=>["x"]))])assert.throws(()=>encode(x));});
check("V2 stored marker and explicit format binding",()=>{const b=encode(doc([["Hola"]]));assert(b.startsWith(PREFIX_V2));assert.throws(()=>decodeOutgoing(b,undefined));assert.throws(()=>decodeOutgoing(b,"cga-rich-v1"));assert.throws(()=>decodeOutgoing(PREFIX+"Hola","cga-rich-v2"));assert.throws(()=>outgoingBody(b,false));assert.equal(sentText(b),"Hola");});
check("V2 noncanonical payloads and malformed history",()=>{const b=encode(doc([["Hola"]]));assert.throws(()=>decodeOutgoing(b.replace('"v":2','"v": 2'),"cga-rich-v2"));assert.throws(()=>decodeOutgoing(PREFIX_V2+"{}","cga-rich-v2"));assert.equal(sentText(PREFIX_V2+"{}"),"[Formato de correo no disponible]");});
check("V2 canonical output stable with emoji and literal markers",()=>{const d=doc([["🙂 **literal** _x_"]]);const b=encode(d);assert.equal(encode(validateRichV2(d)),b);assert.equal(decodeOutgoing(b,"cga-rich-v2").text,"🙂 **literal** _x_");});
check("V2 style changes alter reserved body",()=>assert.notEqual(encode(doc([["X",{m:1}]])),encode(doc([["X",{m:2}]]))));

console.log(JSON.stringify({passes:count,failures:0}));
