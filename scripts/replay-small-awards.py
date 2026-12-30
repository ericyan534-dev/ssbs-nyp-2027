#!/usr/bin/env python3
"""SSBS 2027 small awards. Run with Python 3, no network or packages required.
Replay the original shuffle, skip the ten big-prize tickets,
then take groups of 200, 100 and 50. Other tickets from the same buyers qualify.
The seed uses the frozen manifest digest from https://ssbs.app/api/v1/draw/proof.
The code checks the signed round's randomness against its signature hash. For
independent signature validation use the SSBS full draw verifier.
"""
import hashlib, hmac, json, struct
data = __REPLAY_DATA__
def u64(n):
    return struct.pack(">Q", n)
def words(seed):
    counter = 0
    while True:
        yield from struct.unpack(">8I", hmac.digest(seed, u64(counter), "sha256"))
        counter += 1
def replay(d):
    tickets = sorted(d["entries"])
    rnd = bytes.fromhex(d["randomness"])
    if hashlib.sha256(bytes.fromhex(d["signature"])).digest() != rnd:
        raise ValueError("Randomness mismatch")
    seed = hashlib.sha256(b"SSBS-NYP-2027-V2\0" + bytes.fromhex(d["nonce"])
                          + bytes.fromhex(d["digest"]) + u64(d["round"]) + rnd).digest()
    stream = words(seed)
    for size in range(len(tickets), 1, -1):
        limit = (2**32 // size) * size
        x = next(stream)
        while x >= limit:
            x = next(stream)
        j = x % size
        tickets[size-1], tickets[j] = tickets[j], tickets[size-1]
    skip = set(d["originalWinners"])
    if len(set(tickets)) != 2132 or len(skip) != 10 or not skip.issubset(tickets):
        raise ValueError("Entry mismatch")
    eligible = (n for n in tickets if n not in skip)
    return [dict(number=next(eligible), group=g) for g in (200,100,50) for _ in range(g)]
results = replay(data)
digest = hashlib.sha256(json.dumps(results,separators=(",",":")).encode()).hexdigest()
if digest != data["resultHash"]:
    raise ValueError("Result mismatch")
print("group,ticket")
for row in results:
    print(str(row["group"])+","+row["number"])
