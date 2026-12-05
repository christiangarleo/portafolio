#!/usr/bin/env python3
"""Operator-controlled Cloudflare cutover. No database changes, no secrets printed.
Run once from an interactive TTY. Stop at the checkpoints until the controller
has verified the corresponding gates. Never activate the final version blindly.
"""
import json, os, re, subprocess, sys, tempfile
from pathlib import Path
from datetime import datetime, timezone

OLD="43f5ca91-3cc9-474d-8a73-9b5d81ded5f4"
UPLOADED="6322c013-3840-4464-81ef-5faa57ed34c2"
COMPAT="51a83e36-bb48-45e0-b494-680a9fdbadb2"
NAMESPACE="b708de27d4b548dda445ccd15685b9e3"
PIN="10caa5e1a3d62697df6794a83de38ee7aa4e337d"
NAME="cga-mail-share"
ROOT=Path.home()/"cga-release.n7z4kL"/"cloudflare/mail-share-core"
REPO=Path.home()/"cga-bridge-qa.ZG1fOv"
CLI=["npx","--yes","wrangler@4.171.0"]
ORIGIN="https://compartir.christianarleo.com"

def require(ok, msg):
    if not ok: raise RuntimeError(msg)

def run(*args, capture=False, input_bytes=None):
    p=subprocess.run(CLI+list(args),cwd=ROOT,input=input_bytes,
                     stdout=subprocess.PIPE if capture else None,check=True)
    return p.stdout.decode() if capture else ""

def version(v):
    result=json.loads(run("versions","view",v,"--name",NAME,"--json",capture=True))
    require(result.get("id",result.get("version_id"))==v,"Unexpected version response")
    return result

def bindings(obj):
    found=[]
    def walk(x):
        if isinstance(x,dict):
            if "type" in x and "name" in x: found.append(x)
            for y in x.values(): walk(y)
        elif isinstance(x,list):
            for y in x: walk(y)
    walk(obj)
    return found

def verify(v, secret, gate):
    obj=version(v); bs=bindings(obj)
    do=[b for b in bs if b.get("type")=="durable_object_namespace" and b.get("name")=="SHARE_VAULT"]
    require(len(do)==1 and do[0].get("namespace_id")==NAMESPACE and do[0].get("class_name")=="ShareVault","Durable Object mismatch")
    names={b["name"] for b in bs if b.get("type")=="secret_text"}
    require({"ADMIN_KEY","ADMIN_PASSWORD"}.issubset(names),"Administrative secrets missing")
    if secret: require("SHARE_BRIDGE_KEY" in names,"Bridge secret missing")
    def var(n):
        matches=[b for b in bs if b.get("name")==n and b.get("type")=="plain_text"]
        return matches[0].get("text") if len(matches)==1 else None
    require(var("SHARE_ENABLED")=="true" and var("SHARE_MODE")=="own" and var("SHARE_ORIGIN")==ORIGIN,"Unexpected runtime configuration")
    require((var("SHARE_REFERENCE_ONLY")=="true")==gate,"Unexpected reference-only gate")
    require(any(b.get("name")=="ASSETS" and b.get("type")=="assets" for b in bs),"Assets binding missing")
    print("OK version",v,"namespace",NAMESPACE,"reference-only",gate,flush=True)
    return obj

def live():
    obj=json.loads(run("deployments","list","--name",NAME,"--json",capture=True))
    entries=obj if isinstance(obj,list) else obj.get("deployments",obj.get("items",[]))
    require(isinstance(entries,list) and entries,"Could not verify deployment list")
    latest=max(entries,key=lambda x:x.get("created_on",x.get("created_at","")))
    versions=latest.get("versions",[])
    require(len(versions)==1 and float(versions[0].get("percentage",-1))==100,"Unexpected traffic split")
    return versions[0].get("version_id",versions[0].get("id"))

def deploy(v, expected):
    require(live()==expected,"Active version changed unexpectedly")
    run("versions","deploy",v+"@100%","--name",NAME,"--yes")
    require(live()==v,"Deployment not confirmed")

def checkpoint(expected, msg):
    print("\n"+msg,flush=True)
    if input("Escribí "+expected+" únicamente cuando se cumpla el control (o STOP): ").strip()!=expected:
        raise RuntimeError("Operator stopped at checkpoint; no further changes")

def source_etag(obj):
    return obj.get("resources",{}).get("script",{}).get("etag")

def main():
    require(sys.stdin.isatty(),"Execute from a terminal; do not pipe stdin")
    require(ROOT.is_dir() and REPO.is_dir(),"Missing previously prepared release")
    require(live()==OLD,"Active Worker differs from the baseline; stop")
    verify(OLD,False,False)
    uploaded=verify(UPLOADED,False,False)
    compatible=verify(COMPAT,True,False)
    e1,e2=source_etag(uploaded),source_etag(compatible)
    if e1 and e2: require(e1==e2,"Secret version changed script etag")
    else: print("LIMITACION: API does not expose comparable script etag; provenance from upload/secret sequence only.",flush=True)
    subprocess.run(["git","-C",str(REPO),"fetch","--depth","1","origin",PIN],check=True)
    config=json.loads((ROOT/"wrangler.custom-domain.jsonc").read_text())
    expected=subprocess.check_output(["git","-C",str(REPO),"show",PIN+":cloudflare/mail-share-core/wrangler.custom-domain.jsonc"])
    require(config==json.loads(expected),"Release configuration differs from approved source")
    tracked=subprocess.check_output(["git","-C",str(REPO),"ls-tree","-r","--name-only",PIN,"cloudflare/mail-share-core"]).decode().splitlines()
    for name in tracked:
        relative=name.removeprefix("cloudflare/mail-share-core/")
        if not relative.startswith(("src/","public/")): continue
        data=subprocess.check_output(["git","-C",str(REPO),"show",PIN+":"+name])
        require((ROOT/relative).read_bytes()==data,"Release source mismatch: "+relative)
    print("PREFLIGHT CLOUDFLARE OK; no production activation yet.",flush=True)
    checkpoint("CONTINUAR-COMPATIBLE","Control A: informar PREFLIGHT OK en el chat. Mantener CRM cerrado. No activar hasta que CGA confirme los gates de corte y el inventario de Share.")
    deploy(COMPAT,OLD)
    print("COMPATIBLE ACTIVO; no crear nuevos enlaces.",flush=True)
    # Before Edge switches, old runtime cannot create references. Only here can a
    # rollback to the old Worker be safe, and only if the operator confirms no writes.
    answer=input("Abrí Share y comprobá el enlace anterior/listado. Cerrá Share. Escribí LISTADO-OK si se preservó, o STOP si no: ").strip()
    if answer!="LISTADO-OK":
        checkpoint("SIN-REFERENCIAS","Confirmá que no hubo nuevas emisiones ni cambios de Edge/CRM desde el inicio.")
        deploy(OLD,COMPAT)
        print("ROLLBACK WORKER OK; stop",flush=True)
        return
    config["vars"]["SHARE_REFERENCE_ONLY"]="true"
    cfg=ROOT/"wrangler.production-reference-only.jsonc"
    require(not cfg.exists(),"Final config already exists; inspect instead of overwriting")
    cfg.write_text(json.dumps(config,indent=2)+"\n")
    out=run("versions","upload","--config",cfg.name,capture=True)
    ids=re.findall(r"Worker Version ID:\s*([0-9a-f-]{36})",out)
    require(len(ids)==1,"Final upload ID not verified")
    final=ids[0]
    obj=version(final)
    if not any(b.get("type")=="secret_text" and b.get("name")=="SHARE_BRIDGE_KEY" for b in bindings(obj)):
        key=(Path.home()/".cga/secrets/share_bridge.key").read_bytes().strip()
        require(re.fullmatch(rb"[a-f0-9]{64}",key) is not None,"Local key invalid")
        out=run("versions","secret","put","SHARE_BRIDGE_KEY","--name",NAME,capture=True,input_bytes=key)
        ids=re.findall(r"Created version ([0-9a-f-]{36})",out)
        require(len(ids)==1,"Final secret version ID not verified")
        final=ids[0]
    verify(final,True,True)
    require(live()==COMPAT,"Preparing final gate changed production traffic")
    evidence=Path.home()/".cga"/"release-document-20261204.json"
    evidence.write_text(json.dumps({"at":datetime.now(timezone.utc).isoformat(),"baseline":OLD,"compatible":COMPAT,"final":final,"namespace":NAMESPACE,"share_sha":PIN},indent=2)+"\n")
    os.chmod(evidence,0o600)
    print("VERSION FINAL PREPARADA:",final,flush=True)
    checkpoint("ACTIVAR-REFERENCIAS","Control B: informar versión final al chat. No continuar hasta que CGA confirme migración SQL, Edge, web, portal privado, inventario y decisión GO. No emitir referencias durante la pausa.")
    deploy(final,COMPAT)
    print("GATE REFERENCIAS ACTIVO. Verificar UI, emisión/revocación sintética y ausencia de copias; no abrir uso real hasta GO.",flush=True)
    print("No rollback automático tras activación final: conservar lectura compatible y aplicar fix-forward si falla.")

if __name__=="__main__":
    try: main()
    except (RuntimeError,subprocess.CalledProcessError,ValueError,KeyError,OSError) as e:
        print("NO_GO:",str(e),file=sys.stderr)
        sys.exit(1)
