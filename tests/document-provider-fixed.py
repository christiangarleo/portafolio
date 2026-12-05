#!/usr/bin/env python3
"""Deploy the reviewed Share transport fix to the existing isolated QA Worker only."""
import json
import subprocess
from pathlib import Path

root=Path.home()/"cga-bridge-qa.ZG1fOv"
work=root/"cloudflare/mail-share-core"
config=work/"wrangler.bridge-qa.jsonc"
c=json.loads(config.read_text())
assert c["name"]=="cga-share-bridge-qa" and c["main"]=="src/adapter.mjs"
assert c["workers_dev"] is True and not c.get("routes") and not c.get("route") and not c.get("env")
assert c["vars"]["SHARE_ORIGIN"]=="https://cga-share-bridge-qa.munlima.workers.dev"
assert c["vars"]["SHARE_REFERENCE_ONLY"]=="true"
assert c["durable_objects"]["bindings"]==[{"name":"SHARE_VAULT","class_name":"ShareVault"}]
pin="10caa5e1a3d62697df6794a83de38ee7aa4e337d"
subprocess.run(["git","fetch","--depth","1","origin",pin],cwd=root,check=True)
def show(ref,path):
    return subprocess.check_output(["git","show",ref+":"+path],cwd=root,text=True)
source=show(pin,"cloudflare/mail-share-core/src/adapter.mjs")
old="/functions/v1/portfolio-cv-portal"
assert source.count(old)==1
assert 'redirect:"manual"' in source and 'response.status!==200||response.redirected' in source
(work/"src/adapter.mjs").write_text(source.replace(old,"/functions/v1/portfolio-document-bridge-qa"))
subprocess.run(["npx","--yes","wrangler@4.171.0","deploy","--config",config.name],cwd=work,check=True)
test=show("f44a3bc4121368c062bd04f3966b7b620f3632f1","tests/document-provider-qa.py")
assert test.count('h.update(headers or {})')==1
test=test.replace('h.update(headers or {})','h.update({"User-Agent":"Mozilla/5.0 Chrome/131.0.0.0 Safari/537.36"}); h.update(headers or {})')
exec(compile(test,"provider-qa-test","exec"),{"__name__":"__main__"})
