#!/usr/bin/env python3
"""Diagnose return-path transport in the disposable QA Worker only. No secret output."""
import json
import re
import subprocess
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError

root=Path.home()/"cga-bridge-qa.ZG1fOv"
work=root/"cloudflare/mail-share-core"
config=work/"wrangler.bridge-qa.jsonc"
c=json.loads(config.read_text())
origin="https://cga-share-bridge-qa.munlima.workers.dev"
assert c["name"]=="cga-share-bridge-qa" and c["main"]=="src/adapter.mjs"
assert c["workers_dev"] is True and not c.get("routes") and not c.get("route") and not c.get("env")
assert c["vars"]["SHARE_ORIGIN"]==origin and c["vars"]["SHARE_REFERENCE_ONLY"]=="true"
assert c["durable_objects"]["bindings"]==[{"name":"SHARE_VAULT","class_name":"ShareVault"}]
p=work/"src/adapter.mjs"
source=subprocess.check_output(["git","show","3188f05f518dace08f48f8a6a8df23664c00e2fc:cloudflare/mail-share-core/src/adapter.mjs"],cwd=root,text=True)
def once(s,old,new):
    assert s.count(old)==1,"Expected source not unique"
    return s.replace(old,new)
source=once(source,"/functions/v1/portfolio-cv-portal","/functions/v1/portfolio-document-bridge-qa")
probe_js=r'''
const QA_PATH="/__qa/transport";
const qaVariants=["original","headers-only","agent","manual","bare"];
function qaOptions(v,reference,env){
 const headers={"Content-Type":"application/json","X-CGA-Bridge-Key":env.SHARE_BRIDGE_KEY};
 const options={method:"POST",headers,body:JSON.stringify({action:"share_read",reference}),redirect:v==="manual"?"manual":"error"};
 if(v==="original")options.cache="no-store";
 else headers["Cache-Control"]="no-store";
 if(v==="agent"||v==="manual")headers["User-Agent"]="CGA-Share-QA/1.0";
 if(v!=="bare")options.signal=AbortSignal.timeout(8000);
 return options;
}
function qaError(e,env){
 let m=String(e?.message||"").replaceAll(env.SHARE_BRIDGE_KEY||"~never~","[redacted]");
 m=m.replace(/https?:\/\/[^\s]+/gi,"[url]").replace(/[A-Za-z0-9_-]{20,}/g,"[redacted]").replace(/[\r\n]/g," ");
 return {error:String(e?.name||"Error").replace(/[^A-Za-z]/g,"").slice(0,40),message:m.slice(0,180)};
}
async function qaTransport(env){
 const result={};
 for(const v of qaVariants){
  try{
   const r=await fetch(BRIDGE_URL,qaOptions(v,"invalid",env));
   let valid=false;
   try{valid=r.status===403&&(await r.json()).error==="Acceso no disponible";}catch{}
   result[v]={http:r.status,application:valid};
  }catch(e){result[v]=qaError(e,env);}
 }
 return result;
}
'''
diagnostic=once(source,"const slugOk=s=>",probe_js+"\nconst slugOk=s=>")
diagnostic=once(diagnostic,"  if(u.pathname===BRIDGE_PATH){",'''  if(u.pathname===QA_PATH){
   if(!await bridgeAuthorized(req,this.env))return reply(403,{status:"forbidden"});
   return reply(200,await qaTransport(this.env));
  }
  if(u.pathname===BRIDGE_PATH){''')
diagnostic=once(diagnostic," if(url.pathname===BRIDGE_PATH){",''' if(url.pathname===QA_PATH){
  if(url.origin!==origin(env)||url.search||!await bridgeAuthorized(req,env))return reply(403,{status:"forbidden"});
  if(!guard(req,"admin"))return limited();
  const edge=await qaTransport(env);
  const durable=await vault(env).fetch(new Request(url,{method:"POST",headers:{"X-CGA-Bridge-Key":env.SHARE_BRIDGE_KEY}}));
  return reply(200,{edge,durable:await durable.json()});
 }
 if(url.pathname===BRIDGE_PATH){''')
def deploy(s):
    p.write_text(s)
    subprocess.run(["npx","--yes","wrangler@4.171.0","deploy","--config",config.name],cwd=work,check=True)
def probe():
    keys=dict(line.split("=",1) for line in (Path.home()/".cga/secrets/share-qa.env").read_text().splitlines() if line)
    k=keys["CGA_SHARE_QA_BRIDGE_KEY"]
    assert re.fullmatch("[a-f0-9]{64}",k)
    req=Request(origin+"/__qa/transport",data=b"{}",headers={"Content-Type":"application/json","X-CGA-Bridge-Key":k,"User-Agent":"Mozilla/5.0 Chrome/131.0.0.0 Safari/537.36"},method="POST")
    with urlopen(req,timeout=90) as r:
        report=json.loads(r.read(16384))
    print("DIAGNOSTICO TRANSPORTE:",json.dumps(report,ensure_ascii=False),flush=True)
    return report
deploy(diagnostic)
try:
    report=probe()
    selected=next((v for v in ["original","headers-only","agent"] if report.get("durable",{}).get(v,{}).get("application") is True),None)
    if not selected:
        print("NO_GO: ninguna variante segura y acotada obtuvo respuesta de la función QA desde el Durable Object.",flush=True)
        raise SystemExit(2)
    print("TRANSPORTE QA SELECCIONADO:",selected,flush=True)
    corrected=source
    if selected!="original":
        old='headers:{"Content-Type":"application/json","X-CGA-Bridge-Key":env.SHARE_BRIDGE_KEY},body:JSON.stringify({action:"share_read",reference}),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)'
        new='headers:{"Content-Type":"application/json","X-CGA-Bridge-Key":env.SHARE_BRIDGE_KEY,"Cache-Control":"no-store"'+(',"User-Agent":"CGA-Share-QA/1.0"' if selected=="agent" else '')+'},body:JSON.stringify({action:"share_read",reference}),redirect:"error",signal:AbortSignal.timeout(15000)'
        corrected=once(corrected,old,new)
    deploy(corrected)
except BaseException:
    # Remove temporary diagnostic endpoint even when the probe fails.
    deploy(source)
    raise
test=subprocess.check_output(["git","show","f44a3bc4121368c062bd04f3966b7b620f3632f1:tests/document-provider-qa.py"],cwd=root,text=True)
test=once(test,'h.update(headers or {})','h.update({"User-Agent":"Mozilla/5.0 Chrome/131.0.0.0 Safari/537.36"}); h.update(headers or {})')
exec(compile(test,"provider-qa-test","exec"),{"__name__":"__main__"})
