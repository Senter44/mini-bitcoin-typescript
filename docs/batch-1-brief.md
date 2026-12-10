# Batch 1 brief for Codex — secp256k1 + ECDSA from scratch

You are Codex, building batch 1 of a learning project. Claude (the reviewer) will read every file and run the
tests afterwards. Read `README.md` (the project idea) first. Work only inside this folder.

## Goal of batch 1 (README milestones 1 and 2)
Write Bitcoin's elliptic-curve math and ECDSA **by hand** in TypeScript, so the owner can see every step.
Prove it is correct by testing against known values and against a trusted reference library.

## Already set up — do not change unless needed
- Node 24, TypeScript (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), Vitest, coverage (v8, 80% thresholds).
- Scripts: `npm test`, `npm run coverage`, `npm run typecheck`.
- Dev dependency `@noble/secp256k1` v3 is installed **only as a test oracle**. Never import it from `src/`.
- There is no network access. Do not install packages.

## What to build (in `src/`)
| File | Contents |
|---|---|
| `src/field.ts` | Constants `P` (field prime), `N` (group order). `mod(a, m)` (always non-negative), `modInverse(a, m)` (extended Euclid; throw on 0 / non-invertible), `modPow`. BigInt only. |
| `src/point.ts` | Immutable affine `Point` (or a plain readonly type + functions) with an explicit point at infinity. `G`. `isOnCurve`, `add` (handles P+O, P+(−P), doubling), `double`, `negate`, `multiply(k, P)` (double-and-add; reduce k mod N; k=0 → infinity), `equals`. |
| `src/keys.ts` | `publicKeyFromPrivate(d)` (validate 1 ≤ d < N), SEC1 encoding: `encodePoint(P, compressed)` → `Uint8Array` (33 or 65 bytes), `decodePoint(bytes)` (handle 0x02/0x03/0x04, compute y via square root since p ≡ 3 mod 4, reject points not on the curve and bad lengths/prefixes). |
| `src/ecdsa.ts` | `sign(msgHash32, d)` → `{ r, s }` with **RFC 6979 deterministic nonce** (HMAC-SHA256 via `node:crypto`) and **low-s** normalisation (s ≤ N/2, as Bitcoin requires). `verify(sig, msgHash32, Q)` → boolean; reject r or s outside [1, N−1], reject Q = infinity / off-curve. The message is already a 32-byte hash: do not hash it again. |
| `src/der.ts` | Strict DER encode/decode of `{ r, s }` (Bitcoin BIP 66 rules: no negative numbers, no unnecessary leading zeros, correct lengths). Decode must throw on malformed input. |
| `src/bytes.ts` | Small helpers: hex ↔ bytes, bytes ↔ bigint (big-endian, fixed 32-byte output where needed). Validate hex input. |
| `src/index.ts` | Re-export the public API. |

SHA-256 and HMAC come from `node:crypto`; writing hash functions by hand is **not** in scope.

## Tests (in `test/`) — write them first, watch them fail, then implement
1. **Known values:** G is on the curve; 1·G = G; N·G = infinity; (N−1)·G = −G; 2·G and 3·G equal 
   G+G and G+G+G; the private key 1 gives the public key G (compressed `0279BE66…1798`).
2. **Algebra:** associativity / commutativity of `add` on random points; `multiply(a+b, G) = a·G + b·G`;
   P + (−P) = infinity; doubling a point with y = 0 is not possible on this curve, but test infinity handling.
3. **Oracle (differential) tests against `@noble/secp256k1`** for at least 200 random private keys / message hashes
   (use a seeded PRNG or `crypto.randomBytes`; print the seed on failure):
   - public keys (compressed and uncompressed) match byte-for-byte;
   - our signature verifies with noble, and noble's signature verifies with ours;
   - our RFC 6979 signature equals noble's deterministic signature **byte-for-byte**.
   - **Gotcha:** noble v3 hashes the message by default. Call it with `{ prehash: false }` and pass the 32-byte
     hash. Its signatures are 64-byte compact `r‖s` by default and already low-s. Its sync API needs
     `secp.hashes.sha256` and `secp.hashes.hmacSha256` set — set them from `node:crypto` in the test setup.
     Read `node_modules/@noble/secp256k1/README.md` and `index.d.ts` for the exact API.
4. **Negative tests:** tampered message, tampered r or s, wrong public key, r or s = 0 or ≥ N, high-s signature
   handling (document whether `verify` accepts high-s; Bitcoin consensus accepts it for old transactions, policy
   rejects it — export a separate `isLowS` helper), off-curve points, bad SEC prefixes, malformed DER cases.
5. Coverage must pass the 80% thresholds (`npm run coverage`).

## Rules
- Readable, teaching-quality code: short functions (< 50 lines), clear names, a comment pointing to the math where
  it helps (for example "slope λ = (3x² + a) / 2y, a = 0 for secp256k1"). Files < 400 lines.
- Immutable data; no classes with mutable state.
- No `any`. No console output in `src/`.
- Not constant-time and not for real keys — say so in a header comment in `src/ecdsa.ts`.
- Do not edit `README.md`'s idea text. Add a short `## Status` section at its end listing what batch 1 delivered and how to run the tests.

## When you finish
Run `npm run typecheck`, `npm test` and `npm run coverage`. Your final answer must list: files created, test
count and results, coverage numbers, any test you could not make pass, any decision the reviewer should check,
and anything you were unsure about. Do not claim something passed unless you ran it.
