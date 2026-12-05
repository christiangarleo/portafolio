#!/usr/bin/env python3
"""Instrument ONLY the disposable QA Worker; no production configuration or credentials."""
import json
import re
import subprocess
from pathlib import Path

root = Path.home() / "cga-bridge-qa.ZG1fOv"
work = root / "cloudflare/mail-share-core"
config = work / "wrangler.bridge-qa.jsonc"
c = json.loads(config.read_text())
assert c["name"] == "cga-share-bridge-qa"
assert c["main"] == "src/adapter.mjs"
assert c["workers_dev"] is True and not c.get("routes") and not c.get("route")
assert c["vars"]["SHARE_ORIGIN"] == "https://cga-share-bridge-qa.munlima.workers.dev"
assert c["vars"]["SHARE_REFERENCE_ONLY"] == "true"
assert c["durable_objects"]["bindings"] == [{"name":"SHARE_VAULT","class_name":"ShareVault"}]
assert not c.get("env")
p = work / "src/adapter.mjs"
s = subprocess.check_output(["git","show","3188f05f518dace08f48f8a6a8df23664c00e2fc:cloudflare/mail-share-core/src/adapter.mjs"],cwd=root,text=True)
def replace(old,new):
    global s
    assert s.count(old) == 1, "Expected source not found"
    s = s.replace(old,new)
replace('/functions/v1/portfolio-cv-portal','/functions/v1/portfolio-document-bridge-qa')
start = s.index("async function fetchReference(")
end = s.index("const slugOk=",start)
s = s[:start] + """async function fetchReference(reference,env){
 if(!tokenOk(env.SHARE_BRIDGE_KEY))throw Error("qa-key");
 let signal;
 try{signal=AbortSignal.timeout(15000);}catch{throw Error("qa-timeout-api");}
 let response;
 try{
  response=await fetch(BRIDGE_URL,{method:"POST",headers:{"Content-Type":"application/json","X-CGA-Bridge-Key":env.SHARE_BRIDGE_KEY},body:JSON.stringify({action:"share_read",reference}),redirect:"error",cache:"no-store",signal});
 }catch(e){
  const m=String(e?.message||"");
  throw Error(/cache/i.test(m)?"qa-fetch-cache":/timeout|abort/i.test(m)?"qa-fetch-timeout":/network|connect|dns|fetch/i.test(m)?"qa-fetch-network":"qa-fetch-other");
 }
 if(!response.ok)throw Error("qa-edge-http-"+response.status);
 if(response.headers.get("Content-Type")!=="application/pdf")throw Error("qa-edge-mime");
 try{return await readBounded(response,POLICY.maxBytes);}catch{throw Error("qa-edge-body");}
}
""" + s[end:]
replace('bytes=await this.readReference(d.reference,this.env);','bytes=await this.readReference(d.reference,this.env);')
replace('}catch{return reply(503,{status:"unavailable"});}\n }\n}', '''}catch(e){
   const code=String(e?.message||"");
   return reply(503,{status:/^qa-(key|timeout-api|fetch-(cache|timeout|network|other)|edge-(http-[1-5][0-9]{2}|mime|body))$/.test(code)?code:"qa-other"});
  }
 }
}''')
p.write_text(s)
subprocess.run(["npx","--yes","wrangler@4.171.0","deploy","--config",config.name],cwd=work,check=True)
test = subprocess.check_output(["git","show","f44a3bc4121368c062bd04f3966b7b620f3632f1:tests/document-provider-qa.py"],cwd=root,text=True)
test = test.replace('h.update(headers or {})','h.update({"User-Agent":"Mozilla/5.0 Chrome/131.0.0.0 Safari/537.36"}); h.update(headers or {})')
test = test.replace('raise RuntimeError(f"{label}: HTTP {code}, esperado {expected}")','''try:
            diagnostic = json.loads(body).get("status", "")
        except Exception:
            diagnostic = ""
        if not re.fullmatch(r"qa-(key|timeout-api|fetch-(cache|timeout|network|other)|edge-(http-[1-5][0-9]{2}|mime|body)|other)", diagnostic):
            diagnostic = "sin diagnóstico QA"
        raise RuntimeError(f"{label}: HTTP {code}, esperado {expected}; {diagnostic}")''')
exec(compile(test,"provider-qa-test","exec"),{"__name__":"__main__"})
