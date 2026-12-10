# Milestone 7 review (SegWit v0): Claude (Opus 5.5), 2026-12-10

Codex built milestone 7 from `docs/segwit-brief.md`; its own report is `docs/segwit-codex-report.md`.

## Verdict: **Approved**, after two reviewer test fixes (no source changes)

## Test data (fetched and checked by Claude before Codex started)
`test/fixtures/segwit.json` (md5 `068ca55d9b9bad580ecfcb145b611138`) was made by `scripts/fetch-segwit-fixtures.mjs`
from mempool.space and the BIP 143 text. Running the script again reproduces it exactly, apart from the date.

What it holds:
- Blocks **482683** (Sept 2017, 9,288 bytes) and **620394** (Feb 2020, 10,611 bytes).
- 29 spends with 89 inputs:

  | Input type | Count |
  |---|---|
  | P2PKH | 53 |
  | P2SH-P2WSH | 24 |
  | Legacy P2SH | 2 |
  | P2WPKH | 6 |
  | P2SH-P2WPKH | 2 |
  | P2WSH | 2 |
- The raw hex of every previous transaction those inputs spend.
- BIP 143's 13 published sighashes.

Checked with my own code, not the project's:
- both witness commitments equal `hash256(witness root ‖ 32 zero bytes)`;
- every legacy tx's `hash256(raw)` is its txid, and every SegWit tx's is not;
- all 13 BIP 143 sighashes recompute exactly from the spec text.

## What I checked myself
| Check | Result |
|---|---|
| `npm run typecheck` | Pass |
| `npm test` | 1,362 / 1,362 pass, 20 files (+159 from Codex, +1 from the reviewer) |
| `npm run coverage` | 99.28 / 98.51 / 100 / 99.67%; lowest new-code file is `verify-input.ts` at 97.84% branches |
| `npm run playground:build` | JS 137.5 kB (58.5 kB gzip), under the brief's 100 kB budget. Up from 26.5 kB, mostly the 60 kB offline picks file |
| Fixtures | All four md5s unchanged |
| Existing `src/` | Changed only where the brief said: transaction, sighash, block, script and input verification |
| `console` in `src/`, `any`, lines over 110 characters | None |
| Read every new and changed file | Done (notes below) |
| CLI `play segwit` | The four wtxids and weights match my independent hashing and the API |
| Git | Untouched at `1cb2392`. Codex tried `git add` because my brief said "commit its output"; the sandbox blocked it (see follow-ups) |

## Code notes
**Correct, including the traps:**
- `txid`, `legacySighash` and the playground's merkle tree all use the form without witness data. Without the
  merkle-tree change, block 620394's tree would have used wtxids and missed the header's root.
- BIP 143 rules are correct for all six hash types:
  - ANYONECANPAY zeroes hashPrevouts and hashSequence;
  - NONE and SINGLE zero hashSequence;
  - SINGLE with no matching output zeroes hashOutputs, with no legacy "return 1".
- The witness commitment check:
  - takes the **last** matching coinbase output of at least 38 bytes;
  - requires a single 32-byte reserved value;
  - allows a missing commitment only when no transaction, including the coinbase, carries witness data.
- `blockWeight` counts the header and transaction count at 4 WU per byte.
- The verifier checks:
  - the outpoint txid;
  - NULLDUMMY;
  - signature order (keys are never revisited);
  - one canonical push for wrapped witnesses;
  - compressed witness keys;
  - no witness on legacy inputs.

  It returns a reason instead of throwing.

**Stricter than Bitcoin Core (harmless here, but worth knowing):**
- every multisig key must decode, even ones never checked;
- stacks must be exactly the template size, so extra items are rejected even on legacy P2SH;
- an empty multisig signature is an error rather than a skipped match.

## Mutation test (38 deliberate bugs, one at a time, then restored)
| Deliberate bug | Failing tests |
|---|---|
| txid hashes the witness form | 33 |
| Weight counts base bytes ×4 | 2 |
| vsize rounds down | 2 |
| Superfluous witness record accepted | 1 |
| Any witness flag accepted | 1 |
| Witness form never written | 13 |
| Witness items lose their length prefix | 12 |
| Every witness read into input 0 | 39 |
| Legacy sighash includes witness data | 2 |
| hashSequence kept for NONE/SINGLE | 4 |
| hashPrevouts kept for ANYONECANPAY | 6 |
| SINGLE hashes all outputs | 7 |
| Amount not signed | 84 |
| scriptCode without its length | 48 |
| Own nSequence fixed | 7 |
| Version fixed at 1 | 4 |
| Locktime fixed at 0 | 27 |
| Any hash type accepted | 1 |
| Coinbase wtxid not zeroed | 4 |
| Witness root built from txids | 4 |
| First commitment output wins | 1 |
| Missing commitment allowed | 1 |
| **Reserved value length unchecked** | **0 at first, now 1**: see fix 1 |
| Block header weighted ×3 | 2 |
| NULLDUMMY not enforced | 2 |
| Multisig keys revisited | 2 |
| Uncompressed witness key allowed | 2 |
| P2WPKH hash160 unchecked | 2 |
| witnessScript sha256 unchecked | 1 |
| scriptSig allowed on a native input | 1 |
| Wrapped push not canonical | 1 |
| Witness on a legacy input allowed | 1 |
| Witness version unchecked | 1 |
| Multisig signature count unchecked | 2 |
| witnessScript template unchecked | 1 |
| Witness version `OP_RESERVED` accepted | 1 |
| **Multisig m > n accepted** | **0 at first, now 1**: see fix 2 |
| Witness bytes left unlabelled in the playground | 1 |

The two rechecks ran on a fully passing baseline (1,362 / 1,362), and the files were restored byte for byte.

## Reviewer fixes
1. **Five assertions never checked their error message.** In this Vitest version a bare RegExp inside
   `toMatchObject({ reason: /…/ })` is not compared with the string. I confirmed this:
   `{ reason: /reserved/i }` passed against "Witness commitment mismatch".
   - So the commitment tests only checked `ok: false`, which is why a 31-byte reserved value went unnoticed.
   - I replaced them with a `fails()` helper using `expect.stringMatching`, and gave the empty-block case one too.
   - The older test files already use `expect.stringMatching`.
2. **No m > n multisig case with real keys.** `5251ae` has no keys, so it fails the key count before m > n matters.
   I added a 2-of-1 script with one real key, and its 1-of-1 twin as a control.
3. Re-wrapped my own fixture script to the 110-character limit. A rerun proves its output is unchanged.

## Browser test (production build)
| What | Result |
|---|---|
| Four new picks | txid, wtxid and size / weight / vsize correct (192/438/110, 216/534/134, 675/1182/296, 1223/3563/891). Every input ✓ |
| Byte viewer | Marker, flag, witness counts and items are labelled; the 2-of-2 and 2-of-3 witnessScripts are shown as multisig |
| Amount experiment, 2017 mixed tx | +1 sat on a SegWit input: that input ✗, the others ✓. A huge amount on a legacy input: all ✓. "abc": inline error with `aria-invalid`. Reset restores the amount |
| Forge experiment on a SegWit tx | One output changed: all four inputs ✗ |
| Block 620,394 | Weight 23,787 WU; stored = computed `6709c4c4…`; ✓ |
| Pre-SegWit blocks | "No commitment / Not required (no witness)" ✓ |
| 375 px phone width | No horizontal overflow; long hashes wrap |
| Console | No errors |

## Follow-ups (not blocking)
- **Picker labels:** the SegWit entries read like data ("block 620394: 1 input (v0_p2wpkh)"). They come from my
  fixture script, and the picks test pins them to the fixture, so friendlier names need a display-label map in the
  playground.
- **Amount experiment wording:** a changed amount on a multisig input reports "Invalid multisig signature or
  signature order". That is accurate, but "order" is misleading here.
- **Pre-SegWit blocks:** the witness commitment panel also appears on blocks 0–100,002. It could be hidden there, or
  labelled "pre-SegWit".
- **Duplicated logic:** `playground/ui/segwit.ts` repeats the commitment search from `block.ts`. Exporting a
  `findWitnessCommitment` helper would remove the copy.
- **Witness labels:** an empty witness item is always called a "CHECKMULTISIG dummy". That holds for every fixture,
  but not in general.
- **Brief wording:** future briefs say "save it in the folder" and "do not run git", never "commit".
- **Next milestone:** Taproot (Schnorr, BIP 340/341).
