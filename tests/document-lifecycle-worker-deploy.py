#!/usr/bin/env python3
"""Deploy only the reviewed compatible Worker, preserving the existing vault.
No DB, Storage, CRM or grant mutations. No interactive token/password prompts.
Run using the existing local authenticated Wrangler session. Stop on drift.
"""
import json, os, re, subprocess, sys, tempfile
from pathlib import Path, PurePosixPath
from datetime import datetime, timezone
REPO=Path.home()/"cga-bridge-qa.ZG1fOv"
HELPER="bab40995cf4d2ea3b6419af63fbff17ba31e2e42"
WORKER="0aeb791b33b08303e7a49023f9a2f1a4a6991b2c"
BASELINE="3dbcd87a-846c-431e-b0b4-48b3f252841a"
PREFIX="cloudflare/mail-share-core/"
def git(*args):
    return subprocess.check_output(["git","-C",str(REPO),*args],stderr=subprocess.PIPE)
def check(ok,message):
    if not ok: raise RuntimeError(message)
def main():
    for sha in (HELPER,WORKER):
        subprocess.run(["git","-C",str(REPO),"fetch","--depth","1","origin",sha],check=True)
    code=git("show",HELPER+":tests/document-production-cutover.py")
    c={"__name__":"cga_cutover_helpers"};exec(compile(code,"cutover-helper","exec"),c)
    # Only local source verified from the pinned commits. Preserve prior release folder.
    root=Path(tempfile.mkdtemp(prefix="cga-lifecycle-worker."))
    for name in git("ls-tree","-r","--name-only",WORKER,PREFIX).decode().splitlines():
        relative=name.removeprefix(PREFIX)
        if not relative.startswith(("src/","public/")) and relative!="wrangler.custom-domain.jsonc": continue
        p=PurePosixPath(relative)
        check(not p.is_absolute() and ".." not in p.parts,"Unexpected release path")
        dest=root/relative;dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(git("show",WORKER+":"+name))
    config=json.loads((root/"wrangler.custom-domain.jsonc").read_text())
    check(config["name"]=="cga-mail-share" and config["compatibility_date"]=="2025-01-01","Unexpected Worker config")
    check(config["durable_objects"]["bindings"]==[{"name":"SHARE_VAULT","class_name":"ShareVault"}],"Unexpected DO binding")
    check(config["routes"]==[{"pattern":"compartir.christianarleo.com","custom_domain":True}],"Unexpected custom domain")
    config["vars"]["SHARE_REFERENCE_ONLY"]="true"
    cfg=root/"wrangler.production-lifecycle.jsonc";cfg.write_text(json.dumps(config,indent=2)+"\n")
    c["ROOT"]=root
    check(c["live"]()==BASELINE,"Active Worker changed; no upload performed")
    c["verify"](BASELINE,True,True)
    out=c["run"]("versions","upload","--config",cfg.name,capture=True)
    ids=re.findall(r"Worker Version ID:\s*([0-9a-f-]{36})",out)
    check(len(ids)==1,"Upload did not return one verified version")
    version=ids[0];obj=c["version"](version)
    names={b["name"] for b in c["bindings"](obj) if b.get("type")=="secret_text"}
    check({"ADMIN_KEY","ADMIN_PASSWORD"}.issubset(names),"Existing admin secrets missing; do not deploy")
    if "SHARE_BRIDGE_KEY" not in names:
        key=(Path.home()/".cga/secrets/share_bridge.key").read_bytes().strip()
        check(re.fullmatch(rb"[a-f0-9]{64}",key) is not None,"Local bridge key unavailable")
        out=c["run"]("versions","secret","put","SHARE_BRIDGE_KEY","--name","cga-mail-share",capture=True,input_bytes=key)
        ids=re.findall(r"Created version ([0-9a-f-]{36})",out)
        check(len(ids)==1,"Secret-preserving version not confirmed")
        version=ids[0]
    c["verify"](version,True,True)
    check(c["live"]()==BASELINE,"Production changed during preparation")
    c["deploy"](version,BASELINE)
    receipt=Path.home()/".cga"/"release-document-lifecycle-20261205.json"
    receipt.write_text(json.dumps({"at":datetime.now(timezone.utc).isoformat(),"previous":BASELINE,"active":version,"worker_sha":WORKER,"namespace":"b708de27d4b548dda445ccd15685b9e3","reference_only":True},indent=2)+"\n")
    os.chmod(receipt,0o600)
    print("WORKER LIFECYCLE ACTIVE:",version,flush=True)
    print("Scope: Worker only. Keep using existing document model until coordinated SQL/Edge/CRM acceptance. No cleanup schedule enabled.",flush=True)
if __name__=="__main__":
    try: main()
    except RuntimeError as e: print("NO_GO:",str(e),file=sys.stderr);sys.exit(1)
    except Exception as e: print("NO_GO:",type(e).__name__,"; details suppressed",file=sys.stderr);sys.exit(1)
