// Restricted mail formatting. No user-supplied HTML is interpreted.
export const PREFIX="[CGA-RICH-V1]\n";
const escape=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function safeURL(s){try{const u=new URL(s);return u.protocol==="https:"&&!u.username&&!u.password&&s.length<=1000?u.href:null;}catch{return null;}}
function inline(line){
 let html="",text="",last=0;
 const re=/\*\*([^*\n]+)\*\*|_([^_\n]+)_|\+\+([^+\n]+)\+\+|\[([^\]\n]+)\]\(([^)\s]+)\)/g;
 for(const m of line.matchAll(re)){
  const before=line.slice(last,m.index);html+=escape(before);text+=before;
  if(m[1]!==undefined){html+="<strong>"+escape(m[1])+"</strong>";text+=m[1];}
  else if(m[2]!==undefined){html+="<em>"+escape(m[2])+"</em>";text+=m[2];}
  else if(m[3]!==undefined){html+="<u>"+escape(m[3])+"</u>";text+=m[3];}
  else{const url=safeURL(m[5]);if(url){html+='<a href="'+escape(url)+'" style="color:#175ea8;text-decoration:underline">'+escape(m[4])+"</a>";text+=m[4]+" ("+url+")";}else{html+=escape(m[0]);text+=m[0];}}
  last=m.index+m[0].length;
 }
 html+=escape(line.slice(last));text+=line.slice(last);return {html,text};
}
export function renderMail(source){
 if(typeof source!=="string"||source.length>5000)throw Error("invalid_body");
 let html='<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.55;color:#202124;white-space:normal">',text=[],list="";
 for(const raw of source.replace(/\r\n?/g,"\n").split("\n")){
  const match=raw.match(/^(- |\d+\. )(.*)$/);const kind=match?(match[1]==="- "?"ul":"ol"):"";
  if(kind!==list){if(list)html+="</"+list+">";if(kind)html+="<"+kind+' style="margin:0 0 8px;padding-left:25px">';list=kind;}
  const part=inline(match?match[2]:raw);
  if(kind){html+="<li>"+part.html+"</li>";text.push(match[1]+part.text);}
  else{html+='<div style="min-height:1em;white-space:pre-wrap">'+(part.html||"<br>")+"</div>";text.push(part.text);}
 }
 if(list)html+="</"+list+">";
 return {html:html+"</div>",text:text.join("\n")};
}
export function outgoingBody(body,rich){
 const source=String(body).trim();
 if(!source||source.startsWith(PREFIX)||source.startsWith(PREFIX_V2))throw Error("invalid_body");
 const stored=rich?PREFIX+source:source;
 if(stored.length>5000)throw Error("invalid_body");
 return stored;
}
export function decodeOutgoing(body,format){
 if(typeof body!=="string"||!body.trim()||body.length>5000)throw Error("invalid_body");
 if(format==="cga-rich-v1"){
  if(!body.startsWith(PREFIX))throw Error("invalid_format");
  const source=body.slice(PREFIX.length);
  if(!source.trim())throw Error("invalid_body");
  return renderMail(source);
 }
 if(format==="cga-rich-v2")return renderRichV2(parseRichV2(body));
 if(format!=null||body.startsWith(PREFIX)||body.startsWith(PREFIX_V2))throw Error("invalid_format");
 return {text:body};
}
export function sentText(body){if(typeof body!=="string")return body;if(body.startsWith(PREFIX_V2)){try{return renderRichV2(parseRichV2(body)).text;}catch{return "[Formato de correo no disponible]";}}return body.startsWith(PREFIX)?renderMail(body.slice(PREFIX.length)).text:body;}

// V2 structured document: {v:2,b:[{k:"p"|"ul"|"ol"|"q",a?:"left"|"center"|"right"|"justify",i?:0..4,r:[[text, style?], ...]}]}.
// The only HTML producer is this deterministic renderer; no raw HTML,
// arbitrary CSS, remote image, attachment, or incoming HTML accepted.
export const PREFIX_V2="[CGA-RICH-V2]\n";
export const MAIL_MAX_BODY=5000;
export const MAIL_ASSETS=Object.freeze({"cga-gradient-1":Object.freeze({path:"/assets/mail/signature-gradient-v1.png",width:440,height:3,alt:"Separador CGA"})});
export const MAIL_FONTS=Object.freeze({
 sans:"Arial, Helvetica, sans-serif",serif:"Times New Roman, Georgia, serif",
 mono:"Courier New, Courier, monospace",wide:"Arial Black, Arial, sans-serif",
 narrow:"Arial Narrow, Arial, sans-serif",comic:"Comic Sans MS, cursive",
 garamond:"Garamond, Georgia, serif",georgia:"Georgia, serif",
 tahoma:"Tahoma, Arial, sans-serif",trebuchet:"Trebuchet MS, Arial, sans-serif",
 verdana:"Verdana, Arial, sans-serif"
});
export const MAIL_SIZES=Object.freeze({small:12,normal:15,large:20,huge:28});
const own=(o,k)=>Object.hasOwn(o,k);
const isRecord=o=>o!==null&&typeof o==="object"&&!Array.isArray(o)&&(Object.getPrototypeOf(o)===Object.prototype||Object.getPrototypeOf(o)===null);
function keysOnly(o,allowed){if(!isRecord(o)||Object.keys(o).some(k=>!allowed.includes(k)))throw Error("invalid_rich_v2");}
function assertV2(ok){if(!ok)throw Error("invalid_rich_v2");}
function runStyle(s){
 keysOnly(s,["m","f","z","c","h","l"]);
 const out={};
 if(own(s,"m")){assertV2(Number.isInteger(s.m)&&s.m>=0&&s.m<=15);if(s.m)out.m=s.m;}
 if(own(s,"f")){assertV2(typeof s.f==="string"&&own(MAIL_FONTS,s.f));out.f=s.f;}
 if(own(s,"z")){assertV2(typeof s.z==="string"&&own(MAIL_SIZES,s.z));out.z=s.z;}
 for(const k of ["c","h"])if(own(s,k)){assertV2(typeof s[k]==="string"&&/^#[0-9a-f]{6}$/i.test(s[k]));out[k]=s[k].toLowerCase();}
 if(own(s,"l")){assertV2(typeof s.l==="string");const url=safeURL(s.l);assertV2(url&&url.length<=1000);out.l=url;}
 return out;
}
export function validateRichV2(doc){
 keysOnly(doc,["v","b"]);assertV2(doc.v===2&&Array.isArray(doc.b)&&doc.b.length>=1&&doc.b.length<=180);
 let runs=0,total=0,visible=false,images=0;
 const b=doc.b.map(block=>{
  if(block?.k==="img"){keysOnly(block,["k","x","a"]);assertV2(typeof block.x==="string"&&own(MAIL_ASSETS,block.x)&&++images<=4);const result={k:"img",x:block.x};if(own(block,"a")){assertV2(["left","center","right"].includes(block.a));if(block.a!=="left")result.a=block.a;}return result;}
  keysOnly(block,["k","a","i","r"]);assertV2(["p","ul","ol","q"].includes(block.k)&&Array.isArray(block.r));
  const result={k:block.k};
  if(own(block,"a")){assertV2(["left","center","right","justify"].includes(block.a));if(block.a!=="left")result.a=block.a;}
  if(own(block,"i")){assertV2(Number.isInteger(block.i)&&block.i>=0&&block.i<=4);if(block.i)result.i=block.i;}
  result.r=block.r.map(run=>{
   assertV2(Array.isArray(run)&&(run.length===1||run.length===2)&&typeof run[0]==="string"&&run[0].length>0&&!/[\x00-\x1f\x7f]/.test(run[0]));
   const text=run[0];runs++;total+=text.length;assertV2(runs<=240&&total<=MAIL_MAX_BODY);if(text.trim())visible=true;
   const style=run.length===2?runStyle(run[1]):{};return Object.keys(style).length?[text,style]:[text];
  });
  return result;
 });
 assertV2(visible);
 const result={v:2,b};assertV2(PREFIX_V2.length+JSON.stringify(result).length<=MAIL_MAX_BODY);return result;
}
function renderRunV2(run){
 const [text,s={}]=run;let html=escape(text),css=[];
 if(s.f)css.push("font-family:"+MAIL_FONTS[s.f]);
 if(s.z)css.push("font-size:"+MAIL_SIZES[s.z]+"px");
 if(s.c)css.push("color:"+s.c);
 if(s.h)css.push("background-color:"+s.h);
 if(s.m&1)html="<strong>"+html+"</strong>";
 if(s.m&2)html="<em>"+html+"</em>";
 if(s.m&4)html="<u>"+html+"</u>";
 if(s.m&8)html="<s>"+html+"</s>";
 if(s.l)html='<a href="'+escape(s.l)+'" style="color:'+(s.c||"#175ea8")+';text-decoration:underline">'+html+"</a>";
 if(css.length)html='<span style="'+escape(css.join(";"))+'">'+html+"</span>";
 return {html,text:text+(s.l&&s.l!==text?" ("+s.l+")":"")};
}
export function renderRichV2(doc){
 const valid=validateRichV2(doc);let html='<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#202124;white-space:normal">',text=[],list="",number=0;
 for(const b of valid.b){
  const kind=b.k==="ul"||b.k==="ol"?b.k:"";
  if(list!==kind){if(list)html+="</"+list+">";if(kind)html+="<"+kind+' style="margin:0 0 8px;padding-left:25px">';list=kind;number=0;}
  if(b.k==="img"){const asset=MAIL_ASSETS[b.x];html+='<div style="text-align:'+(b.a||"left")+';line-height:1"><img src="https://christianarleo.com'+asset.path+'" alt="'+escape(asset.alt)+'" width="'+asset.width+'" height="'+asset.height+'" style="display:inline-block;width:'+asset.width+'px;max-width:100%;height:auto;border:0"></div>';text.push("────────────────");continue;}
  const parts=b.r.map(renderRunV2);
  const content=parts.map(x=>x.html).join("")||"<br>";
  let css="text-align:"+(b.a||"left")+";white-space:pre-wrap";
  if(b.i)css+=";padding-left:"+b.i*24+"px";
  const tag=kind?"li":b.k==="q"?"blockquote":"div";
  if(b.k==="q")css+=";border-left:3px solid #b0b0b0;margin:4px 0;padding-inline-start:12px";
  html+="<"+tag+' style="'+css+'">'+content+"</"+tag+">";
  const prefix=kind==="ul"?"- ":kind==="ol"?++number+". ":b.k==="q"?"> ":"";
  text.push("  ".repeat(b.i||0)+prefix+parts.map(x=>x.text).join(""));
 }
 if(list)html+="</"+list+">";return {html:html+"</div>",text:text.join("\n")};
}
export function outgoingRichV2(doc){
 const valid=validateRichV2(doc);return PREFIX_V2+JSON.stringify(valid);
}
export function parseRichV2(body){
 if(!body.startsWith(PREFIX_V2))throw Error("invalid_format");
 const parsed=JSON.parse(body.slice(PREFIX_V2.length));
 const canonical=outgoingRichV2(parsed);
 // Canonical bytes bind exact visible content and styles to reservation/idempotency.
 if(canonical!==body)throw Error("invalid_rich_v2");
 return parsed;
}
