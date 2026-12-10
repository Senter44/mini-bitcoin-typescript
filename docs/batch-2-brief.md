# Batch 2 brief for Codex — real blocks, real transactions, real signatures

You are Codex, building batch 2. Claude will read every file, run the tests, and mutation-test them afterwards.
Read `README.md`, `docs/batch-1-review.md`, and the existing `src/` first. Work only inside this folder.
There is no network access; do not install packages.

## Goal (README milestones 3, 4 and 5)
Parse real Bitcoin mainnet bytes, recompute their hashes, verify real signatures with the batch-1 ECDSA code,
and check proof of work. Everything is checked against **real data** in `test/fixtures/`.

## Fixtures (already downloaded and checked by Claude — do not edit them)
- `test/fixtures/blocks.json` — raw bytes of blocks **0** (genesis), **170**, **100000**, **100002**, plus the values the
  API reported for each: `hash`, `merkleRoot`, `bits`, `nonce`, `txCount`, `txids` (in block order).
- `test/fixtures/spends.json` — three real spending transactions, and for **every input** the raw previous
  transaction it spends:
  1. `f4184fc5…` — Satoshi → Hal Finney, block 170: 1 input spending a **P2PK** output.
  2. `220ebc64…` — block 100002: 2 **P2PKH** inputs.
  3. `21d2eb19…` — block 100002: 5 **P2PKH** inputs.
- `scripts/fetch-fixtures.mjs` shows exactly how they were fetched (for reference only; do not run it).

## What to build (in `src/`)
| File | Contents |
|---|---|
| `hash.ts` | `sha256`, `hash256` (double SHA-256), `hash160` (RIPEMD-160 of SHA-256) via `node:crypto` (`ripemd160` works in this Node). |
| `reader.ts` | Pure, bounds-checked readers that return `{ value, next }`: bytes, u8, u32 LE, u64 LE (bigint), **CompactSize** (reject non-canonical encodings, as Bitcoin Core does). Throw a clear error on truncation. |
| `writer.ts` | Matching serializers (u32 LE, u64 LE, CompactSize, concat). |
| `transaction.ts` | Immutable `Transaction` type (version, inputs: prev txid bytes + vout + scriptSig + sequence; outputs: value in **satoshis as bigint** + scriptPubKey; locktime). `parseTransaction(bytes, offset)` → `{ tx, next }`; `serializeTransaction(tx)` must round-trip **byte for byte**; `txid(tx)` as display hex. If the SegWit marker/flag (`0x00 0x01`) appears, throw "SegWit not supported yet" (later batch). |
| `block.ts` | `parseHeader` (80 bytes), `parseBlock` (header + CompactSize count + transactions; must consume every byte, else throw), `blockHash`, `merkleRoot(txidsBytes)` with Bitcoin's duplicate-the-last-hash rule for odd levels, `bitsToTarget` (compact format; reject negative / overflow like Core's `SetCompact`), `checkProofOfWork(header)`. |
| `script.ts` | `parseScript` into ops: data pushes (1–75, `OP_PUSHDATA1/2/4`) and plain opcodes; throw on truncated pushes. Template detection: `isP2PKH` (`76 a9 14 <20> 88 ac`) and `isP2PK` (`<33 or 65-byte key> ac`). No general script interpreter. |
| `sighash.ts` | `legacySighash(tx, inputIndex, scriptCode, hashType)` — the original algorithm: copy the tx, empty every scriptSig, put `scriptCode` (the previous output's scriptPubKey) in this input, serialize, append `hashType` as u32 LE, `hash256`. Support **`SIGHASH_ALL` (0x01) only**; throw a clear error for other types. If `scriptCode` contains `OP_CODESEPARATOR`, throw (not supported). |
| `verify-input.ts` | `verifyInput(tx, inputIndex, prevTx)` → `{ ok: true } | { ok: false, reason }`. Check `txid(prevTx)` equals the input's outpoint, take the spent output's script, then: **P2PKH** — scriptSig is exactly `[sig+hashType, pubkey]`, `hash160(pubkey)` must equal the script's 20 bytes; **P2PK** — scriptSig is exactly `[sig+hashType]`, pubkey comes from the previous script. Then strip the last sig byte as the hash type, decode DER, decode the public key (SEC1, uncompressed keys are normal in 2010), compute the sighash, and call batch-1 `verify`. Never throw for bad input data — return a reason. |
| `index.ts` | Export the new API too. |

## The two traps (get these right, and say in comments where they matter)
1. **Byte order.** Hashes are computed over raw bytes; *displayed* txids and block hashes are the hash bytes
   **reversed**. The txid bytes inside an input's outpoint are stored in raw (internal) order. Proof of work compares
   the header hash read as a **little-endian** number against the target.
2. **Sighash → ECDSA.** The message hash given to `verify` is the 32-byte `hash256` digest **as produced (not reversed)**,
   read big-endian by `verify` like any 32-byte hash. Do not hash it again.

Old (2010) signatures predate BIP 66. If any fixture signature fails the strict batch-1 DER decoder, **do not loosen
`decodeDER`**: report it, and add a separate, clearly named lax decoder only if needed. `verify` already accepts high-s.

## Tests (write first, watch them fail, then implement)
1. **Genesis:** parsing block 0 gives hash `000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f`, one
   transaction with txid `4a5e1e4baab89f3a32518a88c31bc87f618f76673e2cc77ab2127b7afdeda33b`, and merkle root = that txid.
2. **Every fixture block:** header hash = fixture `hash`; tx count and every txid (in order) = fixture; computed merkle
   root = header field = fixture `merkleRoot` (block 100002 has 9 transactions, so the odd rule is exercised);
   `parseBlock` consumes all bytes; every transaction re-serializes to the exact original bytes; proof of work passes;
   `bits` = fixture `bits`.
3. **Proof of work:** `bitsToTarget(0x1d00ffff)` = `0x00ffff × 256^(0x1d−3)`; genesis header with nonce + 1 fails.
4. **Every input of every spend verifies** (8 inputs: 1 P2PK + 2 + 5 P2PKH), and each previous tx's txid matches the outpoint.
5. **Negative:** change one output value → every input of that tx fails; move a scriptSig to another input → fails;
   wrong previous tx → `ok: false` with a reason; hash type ≠ 0x01 → clear reason; P2PKH with a different pubkey
   (hash160 mismatch) → fails; truncated tx / truncated script push / non-canonical CompactSize / trailing block bytes /
   SegWit marker → clear errors.
6. Coverage ≥ 80% for all files (`npm run coverage`).

## Also do (batch-1 review follow-ups)
- `publicKeyFromPrivate` should return `AffinePoint`.
- Remove the meaningless hex-length assertion in `test/ecdsa.test.ts` (around line 17).

## Docs and CI
- Add `.github/workflows/test.yml`: Node 24, `npm ci`, `npm run typecheck`, `npm run coverage`.
- In `README.md` keep the idea text; replace the `## Status` section with an updated one, and add a `## How it works`
  section with a small ASCII diagram: raw bytes → transaction → sighash → ECDSA verify, and block bytes → header hash →
  proof of work / merkle root. Link the math to the owner's pages:
  `../../learning-workspace/docs/bitcoin-ecc/06-signatures.html`, `04-private-to-public.html`, `11-mining-difficulty.html`.

## Rules (same as batch 1)
Teaching-quality code, functions < 50 lines, files < 400 lines, immutable data, no `any`, no console output in `src/`.
Use batch-1 functions; do not duplicate them.

## When you finish
Run `npm run typecheck`, `npm test`, `npm run coverage`. Report: files created/changed, test count and results,
coverage, whether any historic signature needed special handling, decisions the reviewer should check, and anything
you were unsure about. Do not claim something passed unless you ran it.
