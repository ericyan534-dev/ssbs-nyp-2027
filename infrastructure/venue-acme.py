"""Certbot DNS-01 hooks for the Mac venue host's existing Cloudflare CLI profile."""

import json
import os
import re
import subprocess
import sys
import time


def cloudflare(action, *arguments):
    output = subprocess.check_output([
        "/usr/local/bin/cf", "dns", "records", action, *arguments,
        "--profile", "nyp", "--zone", "ssbs.app",
    ], text=True)
    return json.loads(output)


def main():
    domain = os.getenv("CERTBOT_IDENTIFIER") or os.environ["CERTBOT_DOMAIN"]
    if domain != "venue.ssbs.app":
        raise SystemExit("Unexpected certificate hostname")
    name = "_acme-challenge." + domain
    validation = os.environ["CERTBOT_VALIDATION"]
    if sys.argv[1:] == ["cleanup"]:
        record_id = os.environ["CERTBOT_AUTH_OUTPUT"].strip()
        if not re.fullmatch(r"[a-f0-9]{32}", record_id):
            raise SystemExit("Missing challenge record identifier")
        cloudflare("delete", record_id, "--force")
        return

    if sys.argv[1:] != ["auth"]:
        raise SystemExit("Expected auth or cleanup")
    record = cloudflare("create", "--body", json.dumps({
        "type": "TXT", "name": name, "content": validation, "ttl": 60,
    }))
    try:
        for _ in range(30):
            for resolver in ["https://dns.google/resolve", "https://cloudflare-dns.com/dns-query"]:
                answer = subprocess.run([
                    "/usr/bin/curl", "--max-time", "6", "-fsS",
                    "-H", "Accept: application/dns-json", resolver + "?type=TXT&name=" + name,
                ], capture_output=True, text=True)
                if answer.returncode:
                    break
                values = [record["data"] for record in json.loads(answer.stdout).get("Answer", [])]
                if validation not in [value.strip('"') for value in values]:
                    break
            else:
                print(record["id"])
                return
            time.sleep(3)
        raise SystemExit("DNS challenge was not visible")
    except BaseException:
        cloudflare("delete", record["id"], "--force")
        raise


if __name__ == "__main__":
    main()
