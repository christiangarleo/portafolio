from pathlib import Path
import re
p=Path("admin/panel.js").read_text()
start=p.index("function resetMailboxSession(){")
end=p.index("async function openMailboxComposer",start)
node=re.search(r"function node\(tag,text,className\)\{[^\n]+\}",p).group(0)
script=Path("tests/r06-mailbox-browser.mjs").read_text().replace("/*__REAL_NODE_AND_MAILBOX__*/",node+"\n"+p[start:end])
Path("qa-r06-mailbox.mjs").write_text(script)
html=Path("admin/index.html").read_text()
inline="\n".join(re.findall(r"<style\b[^>]*>.*?</style>",html,re.S))
links="\n".join(re.findall(r'<link rel="stylesheet"[^>]*>',html))
links=links.replace('href="./','href="/admin/')
Path("qa-r06-mailbox.html").write_text('<!doctype html><html class="cgaModern" lang="es"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+inline+links+'<script defer src="/theme/modern.js"></script></head><body><div id="loginPanel" hidden></div><main style="padding:12px;min-width:0"><section class="panel cgaMailboxSection"><div id="crmMailbox" class="cgaFormControls"></div></section></main><aside id="mailSettingsPanel" aria-label="Configuración rápida de correo" hidden><div class="cgaComposerHeader"><strong>Configuración rápida</strong><button id="mailSettingsClose" type="button" aria-label="Cerrar configuración" data-cga-icon-only="close">×</button></div><div id="mailGeneralSettings" class="cgaFormControls"></div><div id="mailSignatureSettings" class="cgaFormControls"></div></aside><script type="module" src="/qa-r06-mailbox.mjs"></script></body></html>')
Path("qa-r06-host.html").write_text("""<!doctype html><html><body style="margin:0"><script>const q=new URLSearchParams(location.search),f=document.createElement("iframe");f.style.cssText="border:0;display:block;width:"+q.get("width")+"px;height:900px";f.src="/qa-r06-mailbox.html?"+q;document.body.append(f);</script></body></html>""")

# Build actual composer with synthetic adapters; no live service or login.
composer=p[p.index("async function openMailboxComposer"):].strip()
composer_script=Path("tests/cgm20-composer-browser.mjs").read_text().replace("/*__REAL_COMPOSER__*/",node+"\n"+composer)
Path("qa-cgm20-composer.mjs").write_text(composer_script)
Path("qa-cgm20-composer.html").write_text('<!doctype html><html class="cgaModern" lang="es"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+inline+links+'<script defer src="/theme/modern.js"></script></head><body><div id="loginPanel" hidden></div><div id="mailComposerHost" class="cgaFormControls"></div><script type="module" src="/qa-cgm20-composer.mjs"></script></body></html>')

# Exact existing lead section and notification function; never import panel.js's live client.
lead_start=html.index('<section class="panel" id="leadCRM">')
lead_end=html.index('</section></div>',lead_start)+len('</section>')
lead=html[lead_start:lead_end].replace('id="leadCRM"','id="leadCRM" hidden',1)
notice_start=p.index('function notice(msg,error=false,options={}){')
notice_end=p.index('const publicPortfolioBucket=',notice_start)
notice=p[notice_start:notice_end]
scene_script=Path("tests/i00-visual-scenes.mjs").read_text(encoding="utf-8").replace("/*__REAL_NOTICE__*/",notice)
Path("qa-i00-visual-scenes.mjs").write_text(scene_script,encoding="utf-8")
Path("qa-i00-visual-scenes.html").write_text('<!doctype html><html class="cgaModern" lang="es"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+inline+links+'<script defer src="/theme/modern.js"></script></head><body><div id="loginPanel" hidden></div><main>'+lead+'<section id="visualScene" class="panel cgaFormControls" hidden></section></main><div id="status" role="status" aria-live="polite" hidden></div><script type="module" src="/qa-i00-visual-scenes.mjs"></script></body></html>',encoding="utf-8")
