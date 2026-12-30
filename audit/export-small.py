"""Export smaller awards in verified draw order, preserving leading zeros."""
import csv, json, subprocess, sys
from pathlib import Path

root = Path(__file__).resolve().parent
subprocess.run([sys.executable, str(root / "replay.py")], check=True)
picks = json.loads((root / "small-awards.json").read_text())["picks"]
numbers = [p["number"] for p in picks]
if len(set(numbers)) != 350 or len(numbers) != 350:
    raise ValueError("Expected 350 distinct winning tickets")
page = ["# 350 smaller awards · 小奖中奖号码", "",
        "[Plain text · 全部号码](small-awards.txt) · [CSV](small-awards.csv)", "",
        "Draw order · 按抽取顺序排列", ""]
(root / "small-awards.txt").write_text("\n".join(numbers)+"\n")
with (root / "small-awards.csv").open("w",newline="") as out:
    writer = csv.writer(out,lineterminator="\n")
    writer.writerow(["Order","Group","Ticket"])
    for i,p in enumerate(picks,1):
        writer.writerow([i,p["group"],p["number"]])
start = 0
for size in (200,100,50):
    group = [p["number"] for p in picks if p["group"] == size]
    if len(group) != size or group != numbers[start:start+size]:
        raise ValueError("Group mismatch")
    (root / f"small-{size}.txt").write_text("\n".join(group)+"\n")
    page += [f"## {size} · {start+1}–{start+size}", "", f"[TXT](small-{size}.txt)", ""]
    for i in range(0,size,25):
        page += [f"**{start+i+1}–{start+i+25}**", ""]
        page += ["    "+"  ".join(group[j:j+5]) for j in range(i,i+25,5)]
        page += [""]
    start += size
(root / "small-awards.md").write_text("\n".join(page))
