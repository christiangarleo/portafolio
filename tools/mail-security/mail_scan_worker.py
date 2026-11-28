"""Private ClamAV worker for CGA Mail. Run on a trusted host, never in public CI.
No file names, contents, keys or provider response bodies are logged.
Only the operator supplies server-side credentials via protected environment.
"""
import os, re, json, hashlib, subprocess, tempfile, datetime, urllib.request, urllib.error
from pathlib import Path
MAX_BYTES = 5 * 1024 * 1024
UUID = re.compile(r"^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$")
def verdict(data, row, scanner):
    if not isinstance(data, bytes) or not 0 < len(data) <= MAX_BYTES:
        return "error"
    if len(data) != row["size"] or hashlib.sha256(data).hexdigest() != row["sha"]:
        return "error"
    try:
        code = scanner(data)
    except (OSError, subprocess.SubprocessError):
        return "error"
    return {0: "clean", 1: "infected"}.get(code, "error")

def clam_scan(data):
    with tempfile.TemporaryDirectory(prefix="cga-scan-") as folder:
        path = Path(folder) / "object"
        path.write_bytes(data)
        # Treat encrypted archives and scan limits as blocked, not clean.
        return subprocess.run(
            ["clamscan", "--no-summary", "--stdout",
             "--fail-if-cvd-older-than=2", "--alert-encrypted=yes",
             "--alert-exceeds-max=yes", "--max-scansize=100M",
             "--max-filesize=25M", "--max-recursion=16", "--max-files=10000", str(path)],
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL, timeout=90, check=False,
        ).returncode

def main():
    base = os.environ["CGA_SUPABASE_URL"].rstrip("/")
    key = os.environ["CGA_SUPABASE_SERVICE_ROLE_KEY"]
    if not re.fullmatch(r"https://[a-z0-9]+\.supabase\.co", base) or not key:
        raise RuntimeError("Invalid worker configuration")
    version = subprocess.run(["clamscan", "--version"], capture_output=True,
                             timeout=10, check=True, text=True).stdout.strip()[:180]
    if not version.startswith("ClamAV"):
        raise RuntimeError("Scanner unavailable")
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            return None
    opener = urllib.request.build_opener(NoRedirect)
    def request(path, method="GET", payload=None, limit=65536):
        headers = {"apikey": key, "Authorization": "Bearer " + key,
                   "Content-Type": "application/json", "Prefer": "return=representation"}
        req = urllib.request.Request(base+path, data=None if payload is None else
                                     json.dumps(payload).encode(), headers=headers, method=method)
        with opener.open(req, timeout=30) as response:
            data = response.read(limit+1)
            if len(data) > limit:
                raise ValueError("response too large")
            return data
    cutoff = (datetime.datetime.now(datetime.timezone.utc)-datetime.timedelta(minutes=1)).strftime("%Y-%m-%dT%H:%M:%SZ")
    rows = json.loads(request("/rest/v1/portfolio_crm_files?select=id,user_id,size,sha&scan_status=eq.pending&created_at=lt."+cutoff+"&order=created_at.asc&limit=10"))
    totals = {"clean":0,"infected":0,"error":0,"waiting":0}
    for row in rows:
        if not UUID.fullmatch(row["id"]) or not UUID.fullmatch(row["user_id"]):
            totals["error"] += 1
            continue
        try:
            data = request("/storage/v1/object/authenticated/cga-mail-files/"+row["user_id"]+"/"+row["id"],limit=MAX_BYTES)
        except (urllib.error.URLError, ValueError):
            totals["waiting"] += 1
            continue
        state = verdict(data,row,clam_scan)
        result = {"scan_status":state,"scanned_at":datetime.datetime.now(datetime.timezone.utc).isoformat(),
                  "scanner_version":version,"scan_sha":hashlib.sha256(data).hexdigest()}
        updated = json.loads(request("/rest/v1/portfolio_crm_files?id=eq."+row["id"]+
                      "&user_id=eq."+row["user_id"]+"&sha=eq."+row["sha"]+"&scan_status=eq.pending",
                      "PATCH",result))
        if len(updated)==1:
            totals[state]+=1
    print(json.dumps(totals))
if __name__ == "__main__":
    try:
        main()
    except Exception:
        # Never print exceptions containing paths, keys or response details.
        raise SystemExit("Worker failed closed. Check private configuration and scanner.")
