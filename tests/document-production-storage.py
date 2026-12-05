#!/usr/bin/env python3
"""Production synthetic portal/Storage smoke. Fixed fixture only.
No actual CV, mail, recipient links, admin password or secrets in output.
Service-role key obtained locally from existing authenticated CLI, in memory only.
Publication fixture state is set via scoped service-role PATCH; actual user RPC
transitions were already exercised in rolled-back production SQL.
"""
import base64, hashlib, hmac, json, re, secrets, subprocess, sys, time
from datetime import datetime, timezone, timedelta
from pathlib import Path
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, build_opener, HTTPRedirectHandler
from urllib.error import HTTPError

PROJECT="gprhevdotoykofrxbufv"
BASE="https://"+PROJECT+".supabase.co"
ORIGIN="https://christianarleo.com"
EDGE=BASE+"/functions/v1/portfolio-cv-portal"
LEAD="a21753ef-10f3-44e2-8dd0-c37b1b934a01"
FILE="a21753ef-10f3-44e2-8dd0-c37b1b934b01"
RUC="CGA-PROD-QA-20261204"
EMAIL="cga-prod-qa@example.invalid"
NAME="CGA-PROD-QA-20261204.pdf"
PDF="%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 180] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n5 0 obj\n<< /Length 64 >>\nstream\nBT /F1 18 Tf 40 100 Td (CGA synthetic QA - not a real CV) Tj ET\nendstream\nendobj\nxref\n0 6\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \n0000000115 00000 n \n0000000241 00000 n \n0000000311 00000 n \ntrailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n424\n%%EOF\n".encode("ascii")
SHA=hashlib.sha256(PDF).hexdigest()
SB=Path.home()/".cga/tools/supabase/node_modules/.bin/supabase"
class Stop(Exception): pass
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None
OPENER=build_opener(NoRedirect())
def require(ok,label):
    if not ok: raise Stop(label)
def passed(label): print("OK:",label,flush=True)
def jsonbytes(x): return json.dumps(x,separators=(",",":")).encode()
def iso(seconds): return (datetime.now(timezone.utc)+timedelta(seconds=seconds)).isoformat()
def digest(t): return hashlib.sha256(t.encode()).hexdigest()
def b64(b): return base64.urlsafe_b64encode(b).decode().rstrip("=")
def request(label,url,method="GET",headers=None,body=None,expected=(200,)):
    req=Request(url,method=method,headers={"User-Agent":"Mozilla/5.0 Chrome/131.0.0.0 Safari/537.36",**(headers or {})},data=body)
    try:
        with OPENER.open(req,timeout=25) as r:
            code=r.status; data=r.read(6*1024*1024+1)
    except HTTPError as e:
        code=e.code; data=b""
    except Exception:
        raise Stop(label+": transport failure") from None
    require(code in expected,label+": HTTP "+str(code)+" expected "+str(expected))
    require(len(data)<=6*1024*1024,label+": response exceeds limit")
    return data
def get_key():
    require(SB.is_file(),"Local Supabase CLI unavailable")
    help_=subprocess.run([str(SB),"projects","api-keys","--help"],stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=False)
    require(help_.returncode==0 and b"--project-ref" in help_.stdout and b"--output" in help_.stdout,"CLI api-keys capability not verified")
    p=subprocess.run([str(SB),"projects","api-keys","--project-ref",PROJECT,"--output","json"],stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=False)
    require(p.returncode==0,"CLI could not access project API keys (output suppressed)")
    try:
        rows=json.loads(p.stdout)
        if isinstance(rows,dict): rows=rows.get("api_keys",rows.get("keys",[]))
        keys=[r.get("api_key",r.get("key","")) for r in rows if r.get("name")=="service_role"]
        require(len(keys)==1,"Expected a single legacy service_role key")
        k=keys[0]
        part=k.split(".")[1]; claims=json.loads(base64.urlsafe_b64decode(part+"="*(-len(part)%4)))
        require(claims.get("role")=="service_role","Unexpected key role")
        return k
    except Stop: raise
    except Exception: raise Stop("Could not parse CLI service-role key (output suppressed)") from None
def run():
    key=get_key()
    auth={"apikey":key,"Authorization":"Bearer "+key}
    def rest(table,params,method="GET",body=None):
        data=request("fixture "+method+" "+table,BASE+"/rest/v1/"+table+"?"+urlencode(params),
                     method,{**auth,"Content-Type":"application/json","Prefer":"return=representation"},
                     jsonbytes(body) if body is not None else None, (200,201,204))
        return json.loads(data) if data else []
    def find(table,params):
        rows=rest(table,params)
        require(len(rows)==1,"Expected exactly one synthetic row: "+table)
        return rows[0]
    # Read only the approved fixture rows, never list real records.
    f=find("portfolio_crm_files",{"id":"eq."+FILE,"select":"id,user_id,name,size,sha,scan_sha,scan_status,library_kind,library_title"})
    l=find("portfolio_cv_leads",{"id":"eq."+LEAD,"ruc":"eq."+RUC,"email":"eq."+EMAIL,"select":"id,ruc,email,company_name,cv_document_id"})
    owner=f["user_id"]; assignment=l["cv_document_id"]
    require(re.fullmatch(r"[a-f0-9-]{36}",owner or "") and re.fullmatch(r"[a-f0-9-]{36}",assignment or ""),"Fixture identifiers invalid")
    require(f["name"]==NAME and f["sha"]==SHA and f["scan_sha"]==SHA and f["size"]==len(PDF) and f["scan_status"]=="clean" and f["library_kind"]=="general" and f["library_title"]=="CGA QA TEMPORAL","Fixture metadata mismatch")
    require(l["company_name"]=="CGA QA TEMPORAL","Fixture lead mismatch")
    scope={"id":"eq."+assignment,"lead_id":"eq."+LEAD,"library_file_id":"eq."+FILE}
    d=find("portfolio_cv_documents",{**scope,"select":"id,lead_id,library_file_id,portal_token_hash,portal_expires_at,retired_at,is_active,is_main"})
    require(d["portal_token_hash"] is None and d["portal_expires_at"] is None and d["retired_at"] is None and not d["is_active"] and not d["is_main"],"Fixture already published or retired")
    path=owner+"/"+FILE
    def update_grant(token,expiry):
        rows=rest("portfolio_cv_documents",{**scope,"select":"id"},"PATCH",{"portal_token_hash":digest(token) if token else None,"portal_expires_at":expiry})
        require(len(rows)==1 and rows[0]["id"]==assignment,"Fixture grant update not confirmed")
    def portal(label,payload,status=200):
        b=request(label,EDGE,"POST",{"Content-Type":"application/json","Origin":ORIGIN},jsonbytes(payload),(status,))
        if status==200: return json.loads(b)
        passed(label)
    failures=[]; primary=None; cleanup_storage=False
    try:
        passed("Fixture scope and integrity checked")
        # The SQL setup rejected any pre-existing object with this ID.
        # Only remove this path if an upload attempt was made.
        cleanup_storage=True
        request("synthetic PDF upload",BASE+"/storage/v1/object/cga-mail-files/"+path,"POST",
                {**auth,"Content-Type":"application/pdf","x-upsert":"false","Cache-Control":"max-age=0"},PDF,(200,201))
        passed("Synthetic PDF uploaded to actual private Storage")
        token=secrets.token_hex(32)
        update_grant(token,iso(120))
        base={"ruc":RUC,"token":token}
        payload=portal("positive portal",{"action":"resolve_private_cv",**base})
        require(payload.get("status")=="company" and payload.get("company")=="CGA QA TEMPORAL" and len(payload.get("items",[]))==1 and payload["items"][0]["id"]==assignment,"Positive portal contract mismatch")
        passed("Production portal resolves valid scoped grant")
        obj=portal("positive download",{"action":"download_private_cv",**base,"id":assignment})
        require(obj.get("status")=="ready","Portal download not ready")
        signed=obj.get("url",""); u=urlsplit(signed)
        require(u.scheme=="https" and u.netloc==PROJECT+".supabase.co" and u.path=="/storage/v1/object/sign/cga-mail-files/"+path and bool(u.query) and not u.fragment,"Unexpected signed download target")
        data=request("actual signed PDF",signed)
        require(data==PDF and hashlib.sha256(data).hexdigest()==SHA,"PDF integrity mismatch")
        passed("Production signed URL returns identical PDF bytes and SHA-256")
        portal("Foreign company denied",{"action":"resolve_private_cv","ruc":RUC+"-OTHER","token":token},404)
        portal("Wrong assignment denied",{"action":"download_private_cv",**base,"id":"00000000-0000-4000-8000-000000000099"},404)
        portal("Unknown token denied",{"action":"resolve_private_cv","ruc":RUC,"token":secrets.token_hex(32)},404)
        update_grant(token,iso(-5))
        portal("Expired grant denied",{"action":"resolve_private_cv",**base},404)
        new_token=secrets.token_hex(32); update_grant(new_token,iso(120))
        portal("Previous grant denied",{"action":"resolve_private_cv",**base},404)
        require(portal("rotated grant",{"action":"resolve_private_cv","ruc":RUC,"token":new_token}).get("status")=="company","Rotated grant failed")
        passed("Replacement grant works")
        update_grant(None,None)
        portal("Revoked grant denied",{"action":"resolve_private_cv","ruc":RUC,"token":new_token},404)
        # Positive production Share read against the same original. Do not create
        # a Worker grant without the operator's genuine admin session.
        keys=Path.home()/".cga/secrets"
        bridge=(keys/"share_bridge.key").read_text().strip()
        reference=(keys/"share_reference.key").read_text().strip()
        require(re.fullmatch("[a-f0-9]{64}",bridge) and re.fullmatch("[a-f0-9]{64}",reference) and bridge!=reference,"Production bridge keys unavailable")
        p=b64(jsonbytes({"v":1,"scope":"cga-share-read","id":secrets.token_hex(16),"file":FILE,"owner":owner,"sha":SHA,"size":len(PDF),"exp":int(time.time()*1000)+120000}))
        signed_ref=p+"."+hmac.new(bytes.fromhex(reference),p.encode(),hashlib.sha256).hexdigest()
        read={"action":"share_read","reference":signed_ref}
        rh={"Content-Type":"application/json","X-CGA-Bridge-Key":bridge}
        body=request("actual Share bridge read",EDGE,"POST",rh,jsonbytes(read))
        require(body==PDF,"Share bridge bytes differ")
        passed("Production Share read verifies actual original and SHA-256")
        request("wrong bridge credential",EDGE,"POST",{"Content-Type":"application/json","X-CGA-Bridge-Key":secrets.token_hex(32)},jsonbytes(read),(403,))
        passed("Wrong bridge credential rejected")
        request("invalid Share reference",EDGE,"POST",rh,jsonbytes({"action":"share_read","reference":signed_ref[:-1]+("0" if signed_ref[-1]!="0" else "1")}),(403,))
        passed("Tampered Share reference rejected")
        request("no session Share issue",EDGE,"POST",{"Content-Type":"application/json","Origin":ORIGIN},jsonbytes({"action":"share_issue","file_id":FILE,"slug":"cga-prod-qa","days":1}),(403,))
        passed("Share issue without admin session rejected")
    except Exception as e:
        primary=e if isinstance(e,Stop) else Stop("Unexpected fixture test error (details suppressed)")
    finally:
        def clean(label,fn):
            try: fn(); passed(label)
            except Exception: failures.append(label)
        clean("Fixture grant revoked",lambda:update_grant(None,None))
        def unlink():
            rows=rest("portfolio_cv_leads",{"id":"eq."+LEAD,"ruc":"eq."+RUC,"email":"eq."+EMAIL,"select":"id"},"PATCH",{"cv_document_id":None})
            require(len(rows)==1,"Fixture unlink not confirmed")
        clean("Fixture pointer cleared",unlink)
        def delete_assignment():
            rest("portfolio_cv_documents",scope,"DELETE")
            require(not rest("portfolio_cv_documents",scope),"Fixture assignment remains")
        clean("Fixture assignment removed",delete_assignment)
        def delete_lead():
            q={"id":"eq."+LEAD,"ruc":"eq."+RUC,"email":"eq."+EMAIL}
            rest("portfolio_cv_leads",q,"DELETE")
            require(not rest("portfolio_cv_leads",q),"Fixture lead remains")
        clean("Fixture request and own audit removed",delete_lead)
        def delete_object():
            if cleanup_storage:
                request("remove synthetic object",BASE+"/storage/v1/object/cga-mail-files","DELETE",
                        {**auth,"Content-Type":"application/json"},jsonbytes({"prefixes":[path]}),(200,204))
                request("verify synthetic object absent",BASE+"/storage/v1/object/authenticated/cga-mail-files/"+path,"GET",auth,expected=(400,404))
        clean("Only synthetic Storage object removed",delete_object)
        if "Only synthetic Storage object removed" not in failures and "Fixture assignment removed" not in failures:
            def delete_file():
                q={"id":"eq."+FILE,"user_id":"eq."+owner,"name":"eq."+NAME,"sha":"eq."+SHA}
                rest("portfolio_crm_files",q,"DELETE")
                require(not rest("portfolio_crm_files",q),"Fixture file remains")
            clean("Fixture metadata removed",delete_file)
        else: failures.append("Fixture metadata retained for recovery")
    if failures: raise Stop("CLEANUP INCOMPLETE: "+"; ".join(failures))
    if primary: raise primary
    print("PRODUCTION PORTAL / STORAGE: PASS; synthetic cleanup complete; Share issue/Worker redemption and interactive UI remain gated.",flush=True)
if __name__=="__main__":
    try: run()
    except Stop as e: print("NO_GO:",str(e),file=sys.stderr); sys.exit(1)
    except Exception: print("NO_GO: unexpected preflight error; no credentials printed",file=sys.stderr); sys.exit(1)
