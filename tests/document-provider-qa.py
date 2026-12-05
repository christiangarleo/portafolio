#!/usr/bin/env python3
"""Provider smoke test. QA only; never prints credentials, links, tokens or PDF contents."""
import json
import re
import sys
from pathlib import Path
from urllib.request import Request, build_opener, HTTPRedirectHandler
from urllib.error import HTTPError
from urllib.parse import urlsplit

WORKER = "https://cga-share-bridge-qa.munlima.workers.dev"
EDGE = "https://gprhevdotoykofrxbufv.supabase.co/functions/v1/portfolio-document-bridge-qa"
FILE = "00000000-0000-4000-8000-000000000021"
FIXTURE = b"%PDF-1.4\nCGA synthetic provider QA fixture\n%%EOF\n"
ROOT = Path.home() / ".cga/secrets"

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

opener = build_opener(NoRedirect())

def request(url, payload, headers=None, raw=False):
    h = {"Content-Type": "application/pdf" if raw else "application/json"}
    h.update(headers or {})
    req = Request(url, data=payload if raw else json.dumps(payload).encode(), headers=h, method="POST")
    try:
        with opener.open(req, timeout=30) as r:
            return r.status, r.read(1048576), r.headers
    except HTTPError as e:
        return e.code, e.read(1048576), e.headers

def check(label, response, expected):
    code, body, headers = response
    if code != expected:
        raise RuntimeError(f"{label}: HTTP {code}, esperado {expected}")
    print("OK:", label, flush=True)
    return body, headers

def key(value):
    if not re.fullmatch(r"[a-f0-9]{64}", value):
        raise RuntimeError("Formato de clave QA incorrecto")
    return value

def token(body):
    link = urlsplit(json.loads(body)["link"])
    if (link.scheme, link.netloc, link.path, link.query) != (
        "https", "cga-share-bridge-qa.munlima.workers.dev", "/descargar/qa-bridge", ""
    ) or not re.fullmatch(r"t=[a-f0-9]{64}", link.fragment):
        raise RuntimeError("El enlace no pertenece al entorno QA")
    return link.fragment[2:]

def main():
    keys = dict(line.split("=", 1) for line in (ROOT / "share-qa.env").read_text().splitlines() if line)
    operator = key(keys["CGA_SHARE_QA_OPERATOR_KEY"])
    bridge = key(keys["CGA_SHARE_QA_BRIDGE_KEY"])
    admin = key((ROOT / "share-qa-admin.key").read_text().strip())
    auth = {"Authorization": "Bearer " + operator}
    origin = {"Origin": WORKER}
    issue = {"action": "share_issue", "file_id": FILE, "slug": "qa-bridge", "days": 1}
    check("Edge rechaza emisión sin autorización", request(EDGE, issue), 403)
    check("Edge rechaza lectura sin clave", request(EDGE, {"action":"share_read","reference":"invalid"}), 403)
    check("Edge rechaza referencia inválida con clave válida", request(EDGE, {"action":"share_read","reference":"invalid"}, {"X-CGA-Bridge-Key":bridge}), 403)
    check("Worker rechaza emisión directa sin clave", request(WORKER+"/api/bridge/create", {}), 403)
    _, h = check("Inicio de sesión administrativo QA", request(WORKER+"/admin/share/api/login", {"key":admin}, origin), 200)
    cookie = h.get("Set-Cookie", "").split(";", 1)[0]
    if not re.fullmatch(r"__Host-cga_share=[a-f0-9]{64}", cookie):
        raise RuntimeError("Sesión QA no disponible")
    session = {**origin, "Cookie":cookie}
    def api(action, payload):
        return request(WORKER+"/admin/share/api/"+action, payload, session)
    def listing():
        b, _ = check("Consulta de grants QA", api("list", {}), 200)
        return json.loads(b)
    def redeem(t):
        return request(WORKER+"/api/redeem", {"token":t,"slug":"qa-bridge"}, origin)
    before = None
    try:
        state = listing()
        if state.get("referenceOnly") is not True:
            raise RuntimeError("Gate de referencia exclusiva no activo")
        before = {i["id"] for i in state["items"]}
        if before:
            raise RuntimeError("QA no está vacío; no se modificaron grants previos")
        check("Carga directa de PDF bloqueada", request(WORKER+"/admin/share/api/create", FIXTURE, {**session,"X-Own-Document":"true","X-Filename":"qa.pdf","X-Document-Slug":"qa-bridge","X-Expiry-Days":"1"}, raw=True), 403)
        body, _ = check("Emisión Supabase a Cloudflare", request(EDGE, issue, auth), 200)
        first = token(body)
        state = listing()
        new = [i for i in state["items"] if i["id"] not in before and i["slug"]=="qa-bridge"]
        if len(new)!=1 or new[0]["size"]!=len(FIXTURE):
            raise RuntimeError("Grant QA no coincide con la referencia esperada")
        grant = new[0]["id"]
        body, h = check("Descarga Cloudflare desde Supabase", redeem(first), 200)
        if body != FIXTURE or h.get("Content-Type") != "application/pdf":
            raise RuntimeError("Integridad del PDF incorrecta")
        print("OK: PDF idéntico a la fuente sintética", flush=True)
        body, _ = check("Rotación de enlace", api("rotate", {"id":grant,"slug":"qa-bridge"}), 200)
        second = token(body)
        if first == second:
            raise RuntimeError("Token no rotado")
        check("Enlace anterior invalidado", redeem(first), 404)
        body, _ = check("Enlace rotado descarga correctamente", redeem(second), 200)
        if body != FIXTURE:
            raise RuntimeError("PDF rotado incorrecto")
        check("Revocación", api("revoke", {"id":grant}), 200)
        check("Enlace revocado inutilizable", redeem(second), 404)
        if listing()["items"]:
            raise RuntimeError("Quedaron grants QA activos")
    finally:
        if before == set():
            try:
                for item in listing()["items"]:
                    if item["slug"] == "qa-bridge":
                        check("Limpieza de grant sintético", api("revoke", {"id":item["id"]}), 200)
            except Exception:
                print("AVISO: verificar limpieza de QA", flush=True)
        check("Cierre de sesión QA", api("logout", {}), 200)
    print("PUENTE QA: PRUEBA INTEGRAL APROBADA", flush=True)

if __name__ == "__main__":
    try:
        main()
    except RuntimeError as exc:
        print("FALLO:", exc, file=sys.stderr)
        sys.exit(1)
    except Exception as exc:
        print("FALLO:", type(exc).__name__, file=sys.stderr)
        sys.exit(1)
