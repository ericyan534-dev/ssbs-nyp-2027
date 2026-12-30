"""Open a private first-passkey invitation on the administrator's Mac."""
import argparse
import hashlib
import re
import secrets
import subprocess

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("username")
parser.add_argument("--host", required=True, help="Verified production SSH destination")
parser.add_argument("--control", help="Existing SSH control socket")
args = parser.parse_args()
if not re.fullmatch(r"[a-z0-9_]{3,32}", args.username) or args.host.startswith("-"):
    parser.error("Invalid administrator name or SSH destination")
invitation = secrets.token_hex(32)
digest = hashlib.sha256(invitation.encode()).hexdigest()
ssh = ["ssh", "-o", "StrictHostKeyChecking=yes"]
if args.control:
    ssh += ["-S", args.control, "-o", "BatchMode=yes"]
subprocess.run(ssh + [args.host, "docker", "exec", "ssbs-nyp-api-1", "node",
                      "--experimental-strip-types", "scripts/invite-first-passkey.ts",
                      args.username, digest], check=True)
subprocess.run(["open", "https://admin.ssbs.app/touch-id#invite=" + invitation], check=True)
