export const POLICY=Object.freeze({chunkSize:65536,maxBytes:5*1024*1024,ttlMs:15*60*1000,dayMs:86400000,maxRequests:10});
export function chunks(bytes){
 if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>POLICY.maxBytes)throw Error("invalid size");
 const out=[];for(let i=0;i<bytes.length;i+=POLICY.chunkSize)out.push(bytes.slice(i,i+POLICY.chunkSize));return out;
}
export function joinChunks(parts,size){
 if(!Number.isInteger(size)||size<1||size>POLICY.maxBytes||parts.length!==Math.ceil(size/POLICY.chunkSize))throw Error("invalid metadata");
 const bytes=new Uint8Array(size);let offset=0;for(const part of parts){if(!(part instanceof Uint8Array)||part.length!==Math.min(POLICY.chunkSize,size-offset))throw Error("invalid chunk");bytes.set(part,offset);offset+=part.length;}return bytes;
}
export function fixture(){
 const stream="BT /F1 22 Tf 52 740 Td (CGA MAIL - QA SINTETICO) Tj 0 -40 Td /F1 12 Tf (Documento ficticio. No contiene datos personales.) Tj ET";
 const objs=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>","<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>","<< /Length "+stream.length+" >>\nstream\n"+stream+"\nendstream"];
 let pdf="%PDF-1.4\n",offsets=[0];for(let i=0;i<objs.length;i++){offsets.push(pdf.length);pdf+=(i+1)+" 0 obj\n"+objs[i]+"\nendobj\n";}
 const xref=pdf.length;pdf+="xref\n0 "+offsets.length+"\n0000000000 65535 f \n"+offsets.slice(1).map(x=>String(x).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size "+offsets.length+" /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n";return new TextEncoder().encode(pdf);
}
export function validToken(token){return typeof token==="string"&&/^[a-f0-9]{64}$/.test(token);}
export function eligible(meta,hash,now){return Boolean(meta&&meta.hash===hash&&meta.expires>now&&meta.requests<POLICY.maxRequests);}
export function mayIssue(last,now){return last===undefined||(Number.isSafeInteger(last)&&now-last>=POLICY.dayMs);}
