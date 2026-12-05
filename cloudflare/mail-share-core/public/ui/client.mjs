export const MAX=5*1024*1024;
export function slugFromPath(path){const m=/^\/descargar\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(path);return m&&m[1].length<=64?m[1]:null;}
export function tokenFromHash(hash){const m=/^#t=([a-f0-9]{64})$/.exec(hash);return m?m[1]:null;}
export function checkLink(link,origin,slug,access="private"){const u=new URL(link);if(u.origin!==origin||u.username||u.password||u.search||(access==="private"?(slugFromPath(u.pathname)!==slug||!tokenFromHash(u.hash)):(!["public","protected"].includes(access)||u.pathname!=="/"+slug||Boolean(u.hash))))throw Error("Enlace inválido.");return u.href;}
export function fileName(name){const normalized=String(name).normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/[^A-Za-z0-9 ._-]/g,"-").replace(/\.{2,}/g,"-").replace(/^[^A-Za-z0-9]+/,"").replace(/\.pdf$/i,"").slice(0,115).trim();return (normalized||"documento")+".pdf";}
export async function pdfBytes(r){
 if(!r.ok||r.headers.get("Content-Type")!=="application/pdf")throw Error("unavailable");
 const m=/^attachment; filename="([A-Za-z0-9][A-Za-z0-9 ._-]*\.pdf)"$/i.exec(r.headers.get("Content-Disposition")||"");
 if(!m||m[1].length>120||m[1].includes(".."))throw Error("filename");
 const reader=r.body?.getReader();if(!reader)throw Error("body");const parts=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>MAX){await reader.cancel();throw Error("size");}parts.push(value);}}finally{reader.releaseLock();}
 if(total<16)throw Error("empty");const bytes=new Uint8Array(total);let offset=0;for(const p of parts){bytes.set(p,offset);offset+=p.byteLength;}
 if(!/^%PDF-[12]\.[0-9](?:\r|\n)/.test(new TextDecoder().decode(bytes.subarray(0,10))))throw Error("pdf");
 return {bytes,filename:m[1]};
}
