# Milestone 7 brief for Codex: SegWit v0 (BIP 141, 143, 144)

You are Codex, building milestone 7. Afterwards Claude will read every file, run the tests, mutation-test them, and try
the page in a real browser. Before you start, read:
- `README.md`;
- `docs/batch-2-review.md` and `docs/addresses-review.md`;
- `src/transaction.ts`, `src/sighash.ts`, `src/verify-input.ts` and `src/block.ts`.

Work only inside this folder. There is no network access; do not install packages.

## Goal
Parse, hash and **verify real SegWit transactions and blocks**:
- the witness serialization (BIP 144);
- txid vs wtxid, weight and virtual size, and the block's witness commitment (BIP 141);
- the new signature hash that commits to the input **amount** (BIP 143);
- signature checks for every common v0 spend type, plus the legacy P2SH multisig that real SegWit-era transactions
  mix in.

Taproot (v1, Schnorr) is **not** in scope.

## Fixture (downloaded and checked by Claude; do not edit)
`test/fixtures/segwit.json` was made by `scripts/fetch-segwit-fixtures.mjs` (for reference only; don't run it).

| Field | What it holds |
|---|---|
| `blocks` | Two complete small mainnet blocks: **482683** (Sept 2017, 12 txs, 9,288 bytes) and **620394** (Feb 2020, 17 txs, 10,611 bytes). Each has the API's `hash`, `merkleRoot`, `size`, `weight`, and per-tx `txid`, `size` and `weight` |
| `spends` | 29 transactions (every non-coinbase tx in both blocks, plus two extras) with 89 inputs, each with `prevTxid`, `prevVout`, `prevType` and the API's `value` |
| `prevTxs` | Raw hex of every previous transaction spent (many are SegWit themselves) |
| `bip143` | BIP 143's six worked examples: `unsignedTx`, `signedTx`, and 13 `cases` with `outpoint`, `scriptCodeWithLength` (keeps its CompactSize prefix), `amountLE`, `hashTypeLE` (little-endian hex) and the expected `sigHash` |

The 89 inputs by `prevType`:

| `prevType` | Count | Notes |
|---|---|---|
| `p2pkh` | 53 | legacy |
| `p2sh-p2wsh` | 24 | 2-of-2 and 2-of-3 multisig |
| `p2sh` | 2 | **legacy** 2-of-2 multisig, inside a SegWit tx |
| `v0_p2wpkh` | 6 | native |
| `p2sh-p2wpkh` | 2 | wrapped |
| `v0_p2wsh` | 2 | native 2-of-3 multisig |

The extras are:
- a native P2WSH 2-of-3 spend (block 620428);
- a 1-of-1 P2SH-P2WSH multisig (block 620246).

**Already checked by Claude, independently:**
- both blocks' witness commitments equal `hash256(witnessMerkleRoot ‖ 32 zero bytes)`;
- every legacy tx's `hash256(raw)` is its API txid, and every SegWit tx's is not;
- all 13 BIP 143 sigHashes recompute exactly.

## What to build
| File | Change |
|---|---|
| `transaction.ts` | `TxInput` gains `witness: readonly Uint8Array[]` (empty for legacy). `parseTransaction` reads the BIP 144 form (version, `0x00` marker, `0x01` flag, inputs, outputs, one witness stack per input, locktime); see the parsing rules below. `serializeTransaction` writes the witness form when any input has a witness, and must round-trip **byte for byte**. Add `serializeWithoutWitness`; **`txid` must hash the form without witness**. Add `wtxid` (full form) and `weight` / `vsize` (below). |
| `sighash.ts` | `legacySighash` must serialize **without** witness data. Add `segwitSighash(tx, inputIndex, scriptCode, amount, hashType)` (BIP 143). It supports all six types: ALL, NONE, SINGLE, each with or without ANYONECANPAY. The `scriptCode` argument has no length prefix; the preimage adds it. |
| `block.ts` | `parseBlock` accepts SegWit transactions. Add `witnessMerkleRoot(block)`, using the coinbase wtxid = 32 zero bytes. Add `checkWitnessCommitment(block)` → `{ ok: true } \| { ok: false, reason }`, using the commitment rules below. Add `blockWeight(block)`. |
| `verify-input.ts` | Add `verifySpend(tx, inputIndex, prevout: { value, scriptPubKey })` holding the script logic. `verifyInput(tx, i, prevTx)` checks the outpoint's txid, then calls it. Never throw for bad data: return a reason. Supported spend types are listed below. |
| `script.ts` | Template helpers as needed: `isP2SH`, witness program detection, and `parseMultisig(script)` → `{ m, keys }` for `OP_m <33/65-byte keys> OP_n OP_CHECKMULTISIG`. |
| `index.ts` | Export the new API |

**Parsing rules:**
- A marker followed by a flag other than `0x01` is an error.
- A SegWit-form tx whose witnesses are all empty is an error ("superfluous witness record", as in Bitcoin Core).
- Delete the old "SegWit not supported yet" error.

**Weight:**
- `weight(tx)` = size without witness × 3 + full size;
- `vsize` = ⌈weight / 4⌉.

**Witness commitment (BIP 141):**
- Use the **last** coinbase output whose script starts with `6a24aa21a9ed`.
- The reserved value is the coinbase input's single 32-byte witness item.
- The commitment equals `hash256(witnessRoot ‖ reservedValue)`.
- A block with no witness data needs no commitment.

**Spend types `verifySpend` supports:**

| Type | What it must check |
|---|---|
| P2PK, P2PKH | As now |
| **P2SH legacy multisig** | scriptSig is `OP_0 <sig>… <redeemScript>`; `hash160(redeemScript)` matches; the redeemScript is a multisig template; `legacySighash` with scriptCode = redeemScript |
| **P2WPKH** | scriptSig is empty; witness is `[sig, 33-byte pubkey]`; `hash160(pubkey)` = program; scriptCode is `76 a9 14 <hash> 88 ac` |
| **P2SH-P2WPKH** | scriptSig is exactly one push of `00 14 <20>`, and its `hash160` matches the P2SH hash; then as P2WPKH |
| **P2WSH** | scriptSig is empty; witness is `[<empty dummy>, sig…, witnessScript]`; `sha256(witnessScript)` = program; scriptCode = witnessScript |
| **P2SH-P2WSH** | scriptSig is exactly one push of `00 20 <32>` and matches the P2SH hash; then as P2WSH |

For P2WSH and P2SH-P2WSH, the witnessScript must be multisig or `<key> OP_CHECKSIG`.

**Multisig** follows `OP_CHECKMULTISIG`:
- the signatures appear in key order;
- walk the keys forward and fail if they run out;
- the dummy must be empty (NULLDUMMY).

**Other `verifySpend` rules:**
- Witness inputs accept the six BIP 143 hash types; legacy inputs stay SIGHASH_ALL only.
- Witness public keys must be compressed (BIP 143 policy; every fixture complies).
- A witness on a non-witness input is an error ("unexpected witness").

## The traps (get these right, and say in comments where they matter)
1. **txid ignores the witness.** Changing a witness signature changes the wtxid but **not** the txid. That is the
   malleability fix. Block merkle roots use txids; the witness commitment uses wtxids.
2. **Legacy sighash in a SegWit tx.** Block 482683's mixed tx (`dcb02876…`) has legacy P2SH inputs. Their sighash
   must serialize the tx *without* witness data.
3. **BIP 143 signs the amount.** Legacy signatures don't commit to the input value; SegWit signatures do. Test both
   directions with `verifySpend`: change the prevout `value` and every SegWit input fails, while every legacy input
   still passes.
4. **Byte order.** The outpoint txid in the preimage is in internal order. The amount is 8-byte LE and the hash type
   4-byte LE, as everywhere else.
5. **SIGHASH_SINGLE with no matching output** gives zero `hashOutputs` in BIP 143. Unlike legacy, there is no
   "return 1" quirk.

## Tests (write first, watch them fail, then implement)
1. **BIP 143, all 13 cases:** `segwitSighash` equals `sigHash`. Strip the scriptCode's CompactSize prefix, decode the
   LE amount and hash type, and find the input by `outpoint`. All six `signedTx` round-trip byte for byte.
2. **Real blocks:**
   - each parses fully;
   - header hash and every txid equal the fixture;
   - merkle root matches;
   - `checkWitnessCommitment` is ok;
   - every tx re-serializes exactly;
   - each tx's `size` and `weight` equal the API's;
   - `blockWeight` and the byte length equal the block's `size` and `weight`.
3. **Every one of the 89 inputs verifies** with `verifyInput`, and the spent output's value equals the fixture `value`.
4. **Malleability:** change one byte of a witness signature → txid unchanged, wtxid changed, that input now fails.
5. **Amount commitment:** trap 3, across all spends.
6. **Negative cases**, each giving a clear reason:
   - witness stacks swapped between inputs;
   - witness removed;
   - multisig signatures reordered;
   - a missing signature;
   - a non-empty dummy;
   - a wrong redeemScript or witnessScript;
   - a scriptSig on a native input;
   - a witness on a legacy input;
   - an uncompressed key in P2WPKH;
   - flag `0x02`;
   - a superfluous witness record;
   - a tampered commitment;
   - a missing commitment when witnesses are present;
   - a reserved value of the wrong length.
7. All existing tests pass. Replace the one that expects "SegWit not supported yet" with one that parses SegWit.
8. Coverage ≥ 80% per file.

## Show it off
- **Data size:** the page must **not** bundle all 89 previous transactions.
  - Write `scripts/make-playground-segwit.mjs`, which copies the playground's chosen spends, their prev txs, and
    block 620394 into `playground/data/segwit-picks.json`. Run it once and commit its output.
  - Add a test that the picks equal the fixture's entries, so the two can't drift.
  - Playground JS must stay under **100 kB gzip**.
- **Transaction section:** add SegWit picks to the picker:
  - native P2WPKH, P2SH-P2WPKH and P2WSH 2-of-3 from the fixture;
  - the mixed 2017 tx.

  For each:
  - the byte viewer labels the marker, flag, witness counts and witness items (signature, public key, witnessScript
    shown as multisig);
  - show txid vs wtxid, and size / weight / vsize with a one-line explanation of the witness discount.
- **New "amount" experiment:** change the spent amount for one input. SegWit inputs go ✗ and legacy inputs stay ✓,
  with a one-line note on why BIP 143 signs the amount.
- **Blocks section:**
  - add block 620394 as a tab;
  - show the witness commitment check (stored vs computed, ✓/✗), the witness merkle root, and the block weight.
- **CLI:**
  - `play tx` covers the new picks;
  - add `play segwit`: txid vs wtxid, weight, the malleability demo and the amount demo.
- **README:** update Status, "Play with it" and the milestones table (add row 7).

## Rules
- Do not edit the fixtures. Change existing `src/` behaviour **only** as listed above.
- Files under 400 lines; functions under 50 lines; no `console` in `src/`; no `any`; immutable data.
- New files obey the 110-character limit and are added to `test/style.test.ts`.

## When you finish
Run `npm run typecheck`, `npm test`, `npm run coverage` and `npm run playground:build`. Report:
- the files you added or changed;
- the test count, results and coverage;
- the JS bundle size;
- any fixture input that surprised you;
- anything you were unsure about.

You cannot see the page, so say so. Do not claim something passed unless you ran it.
