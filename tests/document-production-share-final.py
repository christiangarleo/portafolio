#!/usr/bin/env python3
"""Final production gate and authenticated UI acceptance.
Use only the designated synthetic file. Never enter any secret or link in chat.
Do not delete the source while a grant may still exist.
"""
import getpass, hashlib, json, os, re, subprocess, sys
from pathlib import Path
from urllib.parse import urlencode,urlsplit

REPO=Path.home()/"cga-bridge-qa.ZG1fOv"
FINAL="3dbcd87a-846c-431e-b0b4-48b3f252841a"
COMPAT="51a83e36-bb48-45e0-b494-680a9fdbadb2"
CUTOVER="bab40995cf4d2ea3b6419af63fbff17ba31e2e42"
STORAGE="2f73a2132a5a0fa7c93de8f7f33636e24ef262a7"
NAME="CGA-QA-FINAL.pdf"
TITLE="CGA QA FINAL TEMPORAL"
FILE="b975839f-33de-4f3c-8db5-4d5108320c01"
SLUG="cga-qa-final"
WORKER="https://compartir.christianarleo.com"
def source(pin,path):
    subprocess.run(["git","fetch","--depth","1","origin",pin],cwd=REPO,check=True)
    code=subprocess.check_output(["git","show",pin+":"+path],cwd=REPO)
    ns={"__name__":"cga_helpers"}
    exec(compile(code,path,"exec"),ns)
    return ns
def main():
    if not sys.stdin.isatty(): raise RuntimeError("Interactive terminal required")
    c=source(CUTOVER,"tests/document-production-cutover.py")
    h=source(STORAGE,"tests/document-production-storage.py")
    require=h["require"]; passed=h["passed"]; request=h["request"]; jb=h["jsonbytes"]
    key=h["get_key"]()
    auth={"apikey":key,"Authorization":"Bearer "+key}
    base=h["BASE"]; pdf=h["PDF"]; sha=hashlib.sha256(pdf).hexdigest()
    def rest(table,params,method="GET",body=None):
        data=request("fixture "+method+" "+table,base+"/rest/v1/"+table+"?"+urlencode(params),method,
          {**auth,"Content-Type":"application/json","Prefer":"return=representation"},
          jb(body) if body is not None else None,(200,201,204))
        return json.loads(data) if data else []
    admins=rest("portfolio_cv_admins",{"select":"user_id"})
    require(len(admins)==1,"Unexpected admin inventory")
    owner=admins[0]["user_id"]
    require(re.fullmatch(r"[a-f0-9-]{36}",owner or ""),"Unexpected admin identifier")
    q={"id":"eq."+FILE,"user_id":"eq."+owner}
    require(not rest("portfolio_crm_files",{"id":"eq."+FILE,"select":"id"}),"Fixture already exists; stop for reconciliation")
    path=owner+"/"+FILE
    request("Synthetic path absent",base+"/storage/v1/object/authenticated/cga-mail-files/"+path,headers=auth,expected=(400,404))
    c["verify"](COMPAT,True,False); c["verify"](FINAL,True,True)
    active=c["live"]()
    require(active in (COMPAT,FINAL),"Unexpected active Cloudflare version")
    if active==COMPAT: c["deploy"](FINAL,COMPAT)
    require(c["live"]()==FINAL,"Final gate not active")
    passed("Production reference-only gate active, original namespace preserved")
    def checkpoint(word,description):
        print("\n"+description,flush=True)
        require(input("Escribi "+word+" o STOP: ").strip()==word,"Operator stopped")
    checkpoint("SHARE-OK","Abrí CGA Share en tu navegador. Debe mostrar Enlaces compartidos, mantener los enlaces anteriores y no ofrecer carga directa de PDF. No modifiques ningún enlace anterior. Confirma que no existe un enlace con slug cga-qa-final.")
    metadata=False; uploaded=False; may_have_grant=False; revoked=False
    primary=None
    try:
        rows=rest("portfolio_crm_files",{},"POST",{"id":FILE,"user_id":owner,"name":NAME,"mime":"application/pdf","size":len(pdf),"sha":sha,"scan_status":"clean","scanned_at":h["iso"](0),"scanner_version":"cga-controlled-synthetic-pdf","scan_sha":sha,"library_kind":"general","library_title":TITLE})
        metadata=True
        require(len(rows)==1 and rows[0]["id"]==FILE,"Synthetic file insert not verified")
        uploaded=True
        request("Synthetic upload",base+"/storage/v1/object/cga-mail-files/"+path,"POST",{**auth,"Content-Type":"application/pdf","x-upsert":"false","Cache-Control":"max-age=0"},pdf,(200,201))
        passed("Synthetic file ready in actual catalog")
        def token(prompt):
            value=getpass.getpass(prompt+" (no se muestra; STOP para detener): ").strip()
            require(value!="STOP","Operator stopped")
            u=urlsplit(value)
            require(u.scheme=="https" and u.netloc=="compartir.christianarleo.com" and u.path=="/descargar/"+SLUG and not u.query and re.fullmatch(r"t=[a-f0-9]{64}",u.fragment),"Expected only the designated QA link")
            return u.fragment[2:]
        def redeem(t,status):
            body=request("Worker redemption",WORKER+"/api/redeem","POST",{"Origin":WORKER,"Content-Type":"application/json"},jb({"slug":SLUG,"token":t}),(status,))
            if status==200: require(body==pdf and hashlib.sha256(body).hexdigest()==sha,"Worker PDF integrity mismatch")
        may_have_grant=True
        print("\nCRM: abrí https://christianarleo.com/admin/ y actualizá con Ctrl+F5. En Mail > Redactar > Enlace o Adjuntar archivos > Consultar PDF de biblioteca, elegí CGA QA FINAL TEMPORAL. Nombre del enlace: cga-qa-final. No envíes correo. Copiá el enlace generado.",flush=True)
        first=token("Pegá SOLO acá el enlace sintético")
        redeem(first,200)
        passed("Authenticated CRM issuance and production Worker download; bytes and SHA-256 match")
        print("\nCGA Share: localizá ÚNICAMENTE cga-qa-final. Generá nuevo enlace (rotación) conservando el mismo nombre cga-qa-final. Copiá el nuevo enlace.",flush=True)
        second=token("Pegá SOLO acá el enlace rotado")
        require(first!=second,"Rotation did not change token")
        redeem(first,404);redeem(second,200)
        passed("Rotation verified: old invalid, new downloads exact bytes")
        checkpoint("REVOCADO","En CGA Share revocá ÚNICAMENTE cga-qa-final. Confirmá que desapareció del listado y que los demás enlaces no cambiaron. Cerrá Share y el compositor de prueba SIN enviar ni guardar un borrador.")
        redeem(second,404);revoked=True
        passed("Revoked link unavailable")
    except Exception as e:
        primary=e
    finally:
        if not may_have_grant or revoked:
            if uploaded:
                request("Remove synthetic object",base+"/storage/v1/object/cga-mail-files","DELETE",{**auth,"Content-Type":"application/json"},jb({"prefixes":[path]}),(200,204))
                request("Verify synthetic object absent",base+"/storage/v1/object/authenticated/cga-mail-files/"+path,headers=auth,expected=(400,404))
            if metadata:
                rest("portfolio_crm_files",{**q,"name":"eq."+NAME,"sha":"eq."+sha},"DELETE")
                require(not rest("portfolio_crm_files",q),"Synthetic metadata remains")
            passed("Synthetic source cleaned")
        else:
            print("NO_GO: fixture retained because a grant may exist. Do not delete the original or issue a second link. Reconcile the single QA grant first.",flush=True)
    if primary: raise primary
    print("PRODUCTION SHARE: PASS; reference-only active; UI, authenticated issue, integrity, rotation, revocation and cleanup verified.",flush=True)
if __name__=="__main__":
    try: main()
    except KeyboardInterrupt: print("\nNO_GO: stopped; report checkpoint and reconcile fixture if created.",file=sys.stderr);sys.exit(1)
    except Exception as e:
        if type(e).__name__ in ("Stop","RuntimeError"): print("NO_GO:",str(e),file=sys.stderr)
        else: print("NO_GO: "+type(e).__name__+"; sensitive output suppressed",file=sys.stderr)
        sys.exit(1)
