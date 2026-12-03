// Synthetic, fixed ASCII PDF fixtures. No user-supplied bytes.
const spec=new Map([[1024,[422,"2bed9156aba1b147f6b0bb56d1bb3acea649ee3f2c234c9e50607bfea9c9f699"]],[1048576,[1047966,"3d76ea533c587bae5827279ee6c5dfe1278e0a81e260609333f11637b791df50"]],[5242880,[5242270,"04b1662e8d8158118e684bee917e9004e6e543524cfa52d96ec589156f793816"]]]);
export function fixture(size){
 const s=spec.get(size);if(!s)throw Error("size");
 const [pad,expected]=s;
 const prefix="BT /F1 18 Tf 50 700 Td (CGA synthetic runtime QA) Tj ET\n%",suffix="\n";
 const objs=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>","<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
 let start="%PDF-1.4\n",offsets=[0];for(let i=0;i<objs.length;i++){offsets.push(start.length);start+=(i+1)+" 0 obj\n"+objs[i]+"\nendobj\n";}
 offsets.push(start.length);start+="5 0 obj\n<< /Length "+(prefix.length+pad+suffix.length)+" >>\nstream\n"+prefix;
 let end=suffix+"endstream\nendobj\n",xref=start.length+pad+end.length;
 end+="xref\n0 "+offsets.length+"\n0000000000 65535 f \n"+offsets.slice(1).map(n=>String(n).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size "+offsets.length+" /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n";
 const bytes=new Uint8Array(size),enc=new TextEncoder();if(start.length+pad+end.length!==size)throw Error("fixture length");bytes.set(enc.encode(start));bytes.fill(120,start.length,start.length+pad);bytes.set(enc.encode(end),start.length+pad);return {bytes,expected};
}
export const sizes=Object.freeze([...spec.keys()]);
