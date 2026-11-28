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
 if(!source||source.startsWith(PREFIX))throw Error("invalid_body");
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
 if(format!=null||body.startsWith(PREFIX))throw Error("invalid_format");
 return {text:body};
}
export function sentText(body){return typeof body==="string"&&body.startsWith(PREFIX)?renderMail(body.slice(PREFIX.length)).text:body;}
