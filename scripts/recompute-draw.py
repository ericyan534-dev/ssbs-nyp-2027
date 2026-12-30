#!/usr/bin/env python3
"""Independent stdlib implementation of the published manifest and winner assignment."""
import hashlib
import hmac
import json
import struct
import sys
from pathlib import Path


def assignment(entries, nonce_hex, round_number, randomness, buyer_hashes=None):
    eligible = sorted(entries)
    if len(set(eligible)) != len(eligible):
        raise ValueError("Duplicate entry")
    nonce = bytes.fromhex(nonce_hex)
    if buyer_hashes is None:
        domain = b"SSBS-NYP-2027-V1"
        digest = hashlib.sha256(nonce + ("\n".join(eligible) + "\n").encode("ascii")).digest()
    else:
        if entries != eligible or len(entries) != len(buyer_hashes):
            raise ValueError("Missing or unordered buyer commitments")
        domain = b"SSBS-NYP-2027-V2"
        records = "".join(f"{n}:{h}\n" for n,h in zip(entries,buyer_hashes))
        digest = hashlib.sha256(domain + b"\n" + (nonce_hex+"\n"+records).encode("ascii")).digest()
    seed = hashlib.sha256(domain + b"\x00" + nonce + digest
                          + struct.pack(">Q", round_number) + bytes.fromhex(randomness)).digest()
    def words():
        counter = 0
        while True:
            block = hmac.digest(seed, struct.pack(">Q", counter), "sha256")
            yield from struct.unpack(">8I", block)
            counter += 1
    stream = words()
    for position in range(len(eligible) - 1, 0, -1):
        size = position + 1
        ceiling = (1 << 32) // size * size
        value = next(stream)
        while value >= ceiling:
            value = next(stream)
        other = value % size
        eligible[position], eligible[other] = eligible[other], eligible[position]
    return digest.hex(), eligible


if __name__ == "__main__":
    proof = json.loads(Path(sys.argv[1]).read_text(encoding="utf8"))
    v = proof["version"]
    if v not in (1,2):
        sys.exit("Unrecognized draw version")
    hashes = proof["buyerHashes"] if v == 2 else None
    digest, ordered = assignment(proof["entries"], proof["nonce"], proof["round"], proof["beacon"]["randomness"], hashes)
    if proof["digest"] != digest or proof["total"] != len(ordered):
        sys.exit("Invalid manifest")
    if v == 2:
        lookup = dict(zip(proof["entries"], hashes))
        checks = proof["buyerChecks"]
        selected, seen = [], set()
        for i, number in enumerate(ordered):
            if i >= len(checks):
                sys.exit("Missing buyer check")
            opening = bytes.fromhex(checks[i])
            if len(opening) != 64 or hashlib.sha256(opening).hexdigest() != lookup[number]:
                sys.exit("Incorrect buyer check")
            if opening[:32] not in seen:
                selected.append(number)
                seen.add(opening[:32])
            if len(selected) == len(proof["slots"]):
                break
        if len(selected) != len(proof["slots"]) or len(checks) != i+1:
            sys.exit("Wrong number of winners or buyer checks")
        ordered = selected
    expected = [{"id": slot["id"], "number": ordered[index]} for index, slot in enumerate(proof["slots"])]
    if proof["winners"] != expected:
        sys.exit("Invalid winners")
    print(f"Recomputed {len(expected)} winners from {proof['total']} entries. Use npm run verify for the beacon signature.")
