"""Opt-in local QA of two synthetic files in private CGA Mail storage.
Run on the trusted operator machine, never in public CI. No email is sent.
Creates two non-reusable fixtures; does not delete or modify existing files.
"""
import hashlib, json, os, re, struct, subprocess, uuid, urllib.request, urllib.error, zlib
from mail_scan_worker import scan_batch, self_test, UUID
BASE = "https://gprhevdotoykofrxbufv.supabase.co"
BUCKET = "cga-mail-files"
def pdf():
    stream = b"BT /F1 12 Tf 36 80 Td (CGA Mail synthetic QA) Tj ET\n"
    objs = [b"<< /Type /Catalog /Pages 2 0 R >>",
            b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 120] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
            b"<< /Length "+str(len(stream)).encode()+b" >>\nstream\n"+stream+b"endstream"]
    out = b"%PDF-1.4\n"
    offsets = [0]
    for i, obj in enumerate(objs, 1):
        offsets.append(len(out))
        out += str(i).encode()+b" 0 obj\n"+obj+b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 6\n0000000000 65535 f \n"
    out += b"".join(f"{off:010d} 00000 n \n".encode() for off in offsets[1:])
    return out+b"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n"+str(xref).encode()+b"\n%%EOF\n"
def png():
    def chunk(t, d):
        return struct.pack(">I",len(d))+t+d+struct.pack(">I",zlib.crc32(t+d)&0xffffffff)
    pixels = b"\0"+bytes([9,179,220])*20+bytes([229,0,125])*20+bytes([246,219,14])*20
    return b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">IIBBBBB",60,3,8,2,0,0,0))+chunk(b"IDAT",zlib.compress(pixels*3))+chunk(b"IEND",b"")
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None
def main():
    self_test()
    input("Copia la clave service_role desde Supabase y presiona Enter aqui (no la pegues): ")
    key = subprocess.check_output(["powershell.exe","-NoProfile","-NonInteractive","-Command","Get-Clipboard -Raw"],text=True).strip()
    if not re.fullmatch(r"[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+",key):
        raise ValueError("Clave JWT no reconocida")
    os.environ["CGA_SUPABASE_URL"]=BASE
    os.environ["CGA_SUPABASE_SERVICE_ROLE_KEY"]=key
    opener=urllib.request.build_opener(NoRedirect)
    def req(path, method="GET", data=None, mime="application/json"):
        headers={"apikey":key,"Authorization":"Bearer "+key,"Content-Type":mime,"Prefer":"return=representation","x-upsert":"false"}
        with opener.open(urllib.request.Request(BASE+path,data=data,headers=headers,method=method),timeout=30) as r:
            return r.read(65537)
    print("ETAPA: consultar administrador autorizado",flush=True)
    admins=json.loads(req("/rest/v1/portfolio_cv_admins?select=user_id&limit=2"))
    if len(admins)!=1 or not UUID.fullmatch(admins[0]["user_id"]):
        raise ValueError("Se requiere un unico administrador aprobado")
    owner=admins[0]["user_id"]
    ids=[]
    for ext,mime,data in (("pdf","application/pdf",pdf()),("png","image/png",png())):
        id=str(uuid.uuid4())
        row={"id":id,"user_id":owner,"name":"CGA-QA-"+id[:8]+"."+ext,"mime":mime,"size":len(data),"sha":hashlib.sha256(data).hexdigest(),"reusable":False}
        print("ETAPA: registrar y cargar "+ext.upper(),flush=True)
        inserted=json.loads(req("/rest/v1/portfolio_crm_files","POST",json.dumps(row).encode()))
        if len(inserted)!=1 or inserted[0].get("scan_status")!="pending":
            raise RuntimeError("No se verifico cuarentena inicial")
        req("/storage/v1/object/"+BUCKET+"/"+owner+"/"+id,"POST",data,mime)
        ids.append(id)
    print("ETAPA: analizar solamente los dos archivos QA",flush=True)
    scan_batch(only_ids=ids)
    rows=json.loads(req("/rest/v1/portfolio_crm_files?select=mime,scan_status,sha,scan_sha&id=in.("+",".join(ids)+")"))
    for row in rows:
        print(row["mime"]+": "+row["scan_status"]+" | SHA verificado: "+str(row["sha"]==row["scan_sha"]))
    if len(rows)!=2 or not all(r["scan_status"]=="clean" and r["sha"]==r["scan_sha"] for r in rows):
        raise RuntimeError("No se libero la totalidad de los archivos QA")
    print("PASS: PDF + PNG privados, cuarentena, antivirus y SHA-256.")
if __name__=="__main__":
    try:
        main()
    except urllib.error.HTTPError as e:
        raise SystemExit("QA interrumpido: HTTP "+str(e.code))
    except KeyboardInterrupt:
        raise SystemExit("QA cancelado.")
    except Exception as e:
        raise SystemExit("QA interrumpido: "+type(e).__name__)
