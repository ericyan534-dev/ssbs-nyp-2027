#!/usr/bin/env python3
"""Check the commissioned origins, scheduled archive and disk from the VPS."""
import concurrent.futures
import http.client
import json
import os
import shutil
import ssl
import subprocess
import time


def command(*args):
    return subprocess.check_output(args, text=True, timeout=30).strip()


def probe(target):
    host, path = target
    conn = http.client.HTTPSConnection(host, timeout=10)
    try:
        start = time.monotonic()
        conn.connect()
        expiry = ssl.cert_time_to_seconds(conn.sock.getpeercert()["notAfter"])
        conn.request("GET", path)
        res = conn.getresponse()
        healthy = res.status == 200
        if path == "/health" and healthy:
            healthy = json.loads(res.read(1024)).get("ok") is True
        if path == "/live/v1/state" and healthy:
            healthy = bool(json.loads(res.read(131072)).get("originId"))
        return dict(host=host, path=path, ok=healthy, expires=int(expiry*1000),
                    latency=round((time.monotonic()-start)*1000))
    except (OSError, ValueError, http.client.HTTPException):
        return dict(host=host, path=path, ok=False)
    finally:
        conn.close()


def main():
    targets = [("ssbs.app", "/health"), ("admin.ssbs.app", "/"), ("stage.ssbs.app", "/"), ("ssbs.app", "/live/v1/state")]
    with concurrent.futures.ThreadPoolExecutor(max_workers=len(targets)) as pool:
        origins = list(pool.map(probe, targets))
    now = int(time.time()*1000)
    issues = [r["host"]+r["path"] for r in origins if not r["ok"]]
    if any(r.get("expires", now+31*86400000) < now+7*86400000 for r in origins):
        issues.append("certificate-expiry")
    backup = None
    try:
        repository = json.loads(command("docker","compose","exec","-T","-u","postgres","postgres","pgbackrest","--stanza=nyp","--output=json","info"))[0]
        backups = [b for b in repository["backup"] if not b.get("error")]
        backup = max(b["timestamp"]["stop"] for b in backups)*1000
    except (OSError, subprocess.SubprocessError, KeyError, ValueError, IndexError):
        pass
    if not backup or now-backup > 26*3600000:
        issues.append("backup-overdue")
    for unit in ("ssbs-backup", "ssbs-wal-check"):
        if command("systemctl","show",unit+".timer","--property=ActiveState","--value") != "active" or command("systemctl","show",unit+".service","--property=Result","--value") != "success":
            issues.append(unit)
    disk = shutil.disk_usage("/var/lib")
    if disk.free < 0.10*disk.total:
        issues.append("disk-low")
    report = dict(origins=origins, backup=backup, issues=issues)
    # Server-status mail is opt-in independently of staff sign-in notifications.
    recipients = "OPERATIONS_ALERT_EMAILS=" + os.environ.get("SERVER_STATUS_EMAILS", "")
    subprocess.run(["docker","compose","exec","-T","-e",recipients,"api","node","--experimental-strip-types","scripts/record-operations.ts"],
                   input=json.dumps(report), text=True, check=True, timeout=45)


if __name__ == "__main__":
    main()
