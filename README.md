# SSBS New Year Party 2027 · Draw replay

[350 smaller awards](audit/small-awards.md) · [All 360 winning tickets](audit/winners.csv) · [Frozen record](audit/frozen.json) · [Replay evidence](audit/proof.json) · [Production algorithm](packages/lottery-verifier/index.ts) · [中文说明](README.zh.md)

The December 29 draw used **2,132 eligible tickets**. Six Special Awards and four Grand Awards shared a limit of **one win per buyer account**. A separate replay awarded another 350 tickets.

## Check the numbers

Download this repository and run the following from its root with Python 3.9 or newer. No account, network connection or third-party package is needed.

```sh
python3 audit/replay.py --list
```

The Python implementation recomputes the manifest and shuffle, verifies each buyer check, and compares the 360 assignments with both the public results and CSV. It checks the hash of the beacon signature. For **signature authentication**, use Node.js 22.20 or newer and npm.

```sh
npm ci --ignore-scripts --no-audit
node --experimental-strip-types audit/verify.mjs
```

Add `--live` to the Node command to compare the archive with the [event proof](https://ssbs.app/api/v1/draw/proof), [smaller awards](https://ssbs.app/api/v1/draw/small-awards) and [results](https://ssbs.app/api/v1/results). Verification works offline after dependencies are installed. Keep the leading zeros when searching for a ticket.

## Exact conditions

1. Sales closed early on December 29. At freeze the server sorted all eligible issued numbers, including grants, excluding disabled tickets. The [lock command](audit/lock-event.mjs.txt) checked 196 accounts and the ticket list against the reconciled snapshot. Every ticket occurs once. Names, class, price and purchase time have no role in the shuffle.
2. [Freeze](apps/api/draw.ts) generated a random tag for each account and an independent salt per ticket. The version 2 manifest hashes the nonce and sorted ticket-to-commitment pairs. The [frozen record](audit/frozen.json) also lists the prize order and future Quicknet round **35239085**, scheduled for 2026-12-29 05:03:39 UTC. Its manifest digest is `443bbc94fd16bfe847dd2c57258a03eed05150ba7910cf2f2daf196ad7152fbf`.
3. [The verifier](packages/lottery-verifier/index.ts) checks the round's BLS signature against the configured Quicknet key and hashes that signature to obtain the beacon output. The seed is SHA-256 of the ASCII domain SSBS-NYP-2027-V2 followed by one zero byte, the decoded nonce, decoded manifest digest, unsigned 64-bit big-endian round and decoded beacon output, in that order.
4. HMAC-SHA-256 keyed by the seed produces blocks from a 64-bit big-endian counter starting at zero. Read each block as eight big-endian 32-bit words. For each remaining size m from 2,132 down to 2, reject words at or above floor(2³²/m) × m. Swap index m−1 with the accepted word modulo m.
5. Walk that order once. The first ticket of each new account wins the next slot. Keep the same set of winners across both acts. The only skip was **00002592** at rank 8. Its opening matches its ticket commitment and reveals the same anonymous account tag as **00002590** at rank 3. The next ticket at rank 9 won the next prize.

| Shuffle rank | Award | Ticket |
|---:|---|---|
|1|McLaren W1|00001000|
|2|MG Hi-ν Gundam|00001420|
|3|Kodak Charmera|00002590|
|4|LAMY|00001880|
|5|CHERRY|00002579|
|6|Logitech MX Master 3S|00002735|
|7|Polaroid Now+ Gen 3|00002557|
|9|Meta Quest 3S|00001982|
|10|Sony WH-1000XM6|00002049|
|11|iPad Air|00001222|

The frozen record covers these ten slots. The [350-ticket selection](audit/issue-checked.mjs.txt) was defined separately after the main draw. Start at the beginning of the same permutation, remove only the ten winning ticket numbers, then take 200, 100 and 50 in order. Other tickets from those accounts remain eligible. This is why **00002592** won the first smaller award.

## What the evidence establishes

For uniform independent words, rejection leaves exactly the same number of words for every possible swap index. Fisher–Yates then gives each permutation the same probability. Here the words are pseudorandom, derived from a signed public round and frozen inputs. Under those assumptions each ticket starts with the same chance at the first prize. An account with k tickets has first-prize probability k/2,132. After each main award the next account is weighted by its remaining eligible tickets among accounts that have yet to win.

The replay verifies consistency with these inputs. It cannot independently establish when the organizer first committed to them, the completeness of enrollment, whether one person controlled several accounts, or the absence of other attempts. An independently saved pre-round record is useful for comparison. The later smaller-award rules were outside the original ten-slot commitment.

[site.json](audit/site.json) preserves the public DRAWN response. [proof.json](audit/proof.json) combines this with public ticket data and the anonymous commitments and eleven openings verified from the signed venue archive. It preserves the site phase. No names, account IDs or collection credentials are required. The openings disclose the single repeated account among the eleven checks.

## Application source

Student, admin, stage, venue, API and mail worker code is in [apps](apps). Shared packages, migrations, tests and operational scripts are included. The two historical operation scripts in audit are text for review only. The [source hashes](audit/release.sha256) match 13 files in the archived release packages. These are source comparisons, not an attestation of a running binary.

```sh
npm ci
npm --prefix infrastructure/production ci --ignore-scripts
npm run check
npm run build
npm test
```

The [buyer-limit tests](tests/buyer-limit.test.ts) cover a heavily concentrated ticket pool, modified evidence and agreement between stage and server. Use isolated local services for development. Configure your own origins, merchant integration, storage and credentials before running any operational tools.

Project code is [MIT licensed](LICENSE). Dependencies and fonts retain their own licenses. Deployment secrets, private records, school plans, and event imagery are excluded. The public build uses placeholder art.
