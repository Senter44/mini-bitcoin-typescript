# Batch 1 review — Claude (Opus 5.5), 2026-12-10

Built by Codex (gpt-6-astra, high) from `batch-1-brief.md`. Codex's own report: `batch-1-codex-report.md`.

## Verdict: **Approved** — milestones 1 and 2 done

## What I checked myself (not taken from Codex's report)
| Check | Result |
|---|---|
| `npm run typecheck` | Pass (TypeScript 7, strict) |
| `npm test` | 275 / 275 pass, 5 files |
| `npm run coverage` | Statements 96.75% · Branches 97.16% · Functions 100% · Lines 97.97% (threshold 80%) |
| Read every file in `src/` and `test/` | Done — see notes below |
| Oracle tests really call noble correctly | Yes: `{ prehash: false }`, 64-byte compact compare, sync hashes set from `node:crypto` |
| `@noble/secp256k1` imported from `src/`? | No — tests only |
| Codex stayed inside the brief | Yes: `package.json`, `tsconfig.json`, `vitest.config.ts` unchanged; README idea text kept, `## Status` appended |

## Mutation test (break the code on purpose — do the tests notice?)
| Deliberate bug | Tests that failed |
|---|---|
| Remove low-s normalisation in `sign` | 95 |
| Skip the `mod N` reduction of the hash in RFC 6979 | 3 |
| `verify` accepts a result at infinity | 1 |
| DER decoder allows unnecessary sign padding | 2 |
| `verify` drops the r-range check | **0** — harmless: `R.x mod N` is always < N, so an out-of-range r can never match. The check is defence in depth, not load-bearing. |

All files restored afterwards; suite passes again.

## Correctness notes (all good)
- **Field:** extended-Euclid inverse throws on 0 / non-invertible; `mod` always non-negative.
- **Points:** explicit infinity; `add` handles P+O, P+(−P), doubling; every result goes through `point()`, which
  re-checks the curve equation — slower, but turns any arithmetic slip into an immediate error. Good for learning.
- **Keys:** SEC1 compressed/uncompressed; square root via a^((p+1)/4) with a curve check for non-residues; rejects x ≥ p.
- **ECDSA:** RFC 6979 follows §3.2 exactly, including the step-h K/V update after a rejected nonce; bits2octets
  reduces the hash mod N (tested with z = N, N+1, 2²⁵⁶−1). Low-s matches BIP 62 (s ≤ ⌊N/2⌋). Byte-for-byte equal to
  noble on 200 seeded samples, plus the well-known "Satoshi Nakamoto", d = 1 vector.
- **DER:** BIP 66 rules (8–72 bytes without sighash, no negatives, no extra padding, no long-form lengths,
  no trailing bytes). Keeping "valid encoding" separate from "valid scalar" matches how Bitcoin checks it.

## Small things for batch 2 (no need to fix now)
1. `publicKeyFromPrivate` returns `Point`; returning `AffinePoint` would save callers an infinity check.
2. `test/ecdsa.test.ts` line 17 asserts a 64-char hex length — it tests nothing useful; drop it.
3. RFC 6979 retry lines (`ecdsa.ts` 31–32) are uncovered: reaching them needs r = 0 or s = 0 (probability ≈ 2⁻²⁵⁶).
   Acceptable; documented.
4. Not constant-time — correctly stated in the file header and README.

## Next: batch 2 (README milestones 3–5)
Parse raw block and transaction bytes, re-hash the genesis block header, verify a real legacy P2PKH input
(legacy sighash), and check proof of work against the difficulty target. Codex has no network, so real
block/transaction bytes must be fetched beforehand and saved as test fixtures with their source noted.
