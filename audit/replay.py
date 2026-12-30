"""Independent ticket replay. Node additionally verifies the beacon's BLS signature."""
import csv
import hashlib
import io
import json
import runpy
import sys
from pathlib import Path

here = Path(__file__).resolve().parent
def read(name):
    return json.loads((here / (name + ".json")).read_text())

def require(condition, msg):
    if not condition:
        sys.exit(msg)

p = read("proof")
f = read("frozen")
for key in f:
    if key != "phase":
        require(p[key] == f[key], "Freeze mismatch " + key)
require(p["version"] == 2 and p["round"] == p["beacon"]["round"] == 35239085, "Wrong draw")
require(hashlib.sha256(bytes.fromhex(p["beacon"]["signature"])).hexdigest()
        == p["beacon"]["randomness"], "Wrong beacon output")
assignment = runpy.run_path(str(here.parent / "scripts/recompute-draw.py"))["assignment"]
digest, order = assignment(p["entries"], p["nonce"], p["round"],
                           p["beacon"]["randomness"], p["buyerHashes"])
require(digest == p["digest"] and len(order) == f["total"] == 2132, "Invalid roster")
commitments = dict(zip(p["entries"], p["buyerHashes"]))
seen, awards = {}, []
for rank, check in enumerate(p["buyerChecks"], 1):
    ticket = order[rank-1]
    opening = bytes.fromhex(check)
    require(len(opening) == 64 and hashlib.sha256(opening).hexdigest() == commitments[ticket],
            "Buyer evidence mismatch")
    tag = opening[:32]
    require(len(awards) < 10, "Extra check")
    if tag in seen:
        print(f"Skipped {ticket} at rank {rank}, same account as rank {seen[tag]}")
        continue
    seen[tag] = rank
    slot = f["slots"][len(awards)]
    awards.append((slot["id"], slot["title"], ticket))
require(len(awards) == len(f["slots"]) == 10, "Incomplete draw")
require([dict(id=i,number=n) for i,_,n in awards] == p["winners"], "Main winners mismatch")
big = {n for _,_,n in awards}
others = iter(n for n in order if n not in big)
picks = [dict(number=next(others),group=g) for g in (200,100,50) for _ in range(g)]
require(picks == read("small-awards")["picks"], "Small winners mismatch")
for pick in picks:
    n = pick["number"]
    awards.append(("small-"+n, f"特别奖 · Special Award ({pick['group']})", n))
require(awards == [(r["id"],r["title"],r["number"]) for r in read("results")], "Results mismatch")
table = io.StringIO()
writer = csv.writer(table,lineterminator="\n")
writer.writerow(["Order","Award","Ticket"])
for i,(_,title,number) in enumerate(awards,1):
    writer.writerow([i,title,number])
require(table.getvalue() == (here/"winners.csv").read_text(), "CSV differs")
print("Matched all 360 awards. Run the Node verifier for the signed beacon.")
if "--list" in sys.argv:
    print(table.getvalue(),end="")
