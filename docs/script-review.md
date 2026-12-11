# Milestone 13 review (Script engine and HTLCs): Claude (Opus 5.5), 2026-12-11

Brief: [script-brief.md](script-brief.md). Codex's report: [script-codex-report.md](script-codex-report.md).

## Verdict: **Approved**, after eight reviewer tests and two small page fixes

The interpreter is a careful translation of Bitcoin Core v32.1: legacy, P2SH, SegWit v0 and tapscript
all run through one `EvalScript`/`VerifyScript` pair, with Core's 21 flags, error names and error texts.
It passes all 1,284 rows of Core's `script_tests.json` with the exact expected error, and all 500
vectors of Core's `sighash.json`. Every HTLC story number matches what my own engine worked out before
Codex started. Codex's tests caught 41 of 52 planted bugs; my eight new tests catch ten more, and the last
one changes no answer, so no test can catch it. Milestones 8–12 are byte-for-byte unchanged.

## What I checked myself
| Check | Result |
|---|---|
| `npm run typecheck` | Pass |
| `npm run coverage` | 3,666 / 3,666 pass, 67 files (Codex 3,653; reviewer +13); 99.31 / 98.47 / 100 / 99.78% |
| `npm run playground:build` | JS 256.90 kB (95.24 kB gzip), under the 100 kB budget. CSS 13.57 kB |
| `console` in `src/`, `any`, new lines over 110 characters | None. Four edited lines in `verify-input.test.ts` were already long |
| Read every new and changed file | Done (notes below) |
| Core test data | `core-script-tests.json` and `core-sighash.json` have the same SHA-256 as when I added them |
| Milestones 8–12 | `simulation-`, `upgrade-`, `difficulty-`, `taproot-` and `timelock-results.json` unchanged in git |
| Old tests Codex edited | 8 files. Only the expected texts changed (to Core's), plus cases that were "unsupported" before and are now valid, or refused by relay policy only. No check was dropped |
| Git | Untouched at `6c41ce4`. Codex did not run git |

## Independent check
Before Codex started, my own engine (`m13/script.mjs`, not committed) ran the whole HTLC story and wrote
`test/fixtures/scripts.json`: every txid, size, fee, try code and reason, final balance and the two script
traces, plus the 55 error texts, 113 opcode names and the text-form samples. Codex's code reproduces all
of it, in Node and with the browser's hash adapters (`htlc-story.test.ts`, `htlc-browser.test.ts`).

## Code notes
- `eval.ts` counts opcodes in skipped branches too, and rejects disabled opcodes and `OP_VERIF` even
  there, as Core does. MINIMALIF is consensus in tapscript and relay policy in SegWit v0.
- CLTV and CSV check "negative" before CSV's disable bit. Multisig keeps Core's order, NULLDUMMY and
  NULLFAIL. Tapscript has CHECKSIGADD, the OP_SUCCESS scan before any limit, the annex and the signature
  budget of witness size + 50.
- Legacy scripts remove the signature from the signed script code (FindAndDelete), and relay policy
  refuses a script where that removes anything. One of my own tests tripped over this: an empty
  signature also removes an `OP_0` in the lock. That is Core's behaviour, so I fixed my test, not the code.
- Signatures: Core's lax DER parser without the strict flags, BIP 66 with them, hybrid keys with the
  parity check. The public DER and SEC1 decoders stay strict.
- Signature hashes: legacy handles every 32-bit hash type, the SIGHASH_SINGLE bug and separator removal;
  SegWit v0 accepts any hash type; tapscript signs the position of the last executed separator.
- `verifySpend` with `policy` runs the relay flags first, then the block flags, and marks a relay-only
  failure `policyOnly`. The mempool turns that into `non-mandatory-script-verify-flag`; blocks never
  see relay flags.
- The story: Bob really reads the secret from Carol's witness in block 104, and Mallory copies it from
  Carol's claim in the mempool. Every try runs on a throwaway copy of the node.

## Reviewer changes
- `test/script-edges.test.ts`: 8 tests, one for each catchable planted bug below.
- `playground/lib/script-text.ts` and `test/script-text.test.ts` (5 tests): the sandbox now lists at
  most 300 steps and the top 8 stack items of each, and shortens items over 24 bytes. Before, a 9,440-
  character script printed 7.4 MB of text into the page; now it prints 29 kB.
- The stepper and sandbox name direct pushes "push 32 bytes". Core's own name for them is `OP_UNKNOWN`,
  which looked like an error on the page. The engine and `formatAsm` keep Core's names.
- `README.md`: one sentence on the sandbox limits.
- `THIRD_PARTY_NOTICES.md`: it pointed readers to `.core-ref/README.txt`, which is gitignored. It now
  names the v32.1 tag and the source files directly.
- `docs/script-codex-report.md`: links now work from the `docs` folder (`../src/…`).

## Mutation test (52 deliberate bugs, one at a time, then restored)
Codex's tests caught 41 of 52. By file: `eval.ts` 7/8, `control-ops.ts` 2/3, `number.ts` 3/3,
`stack-ops.ts` 2/2, `numeric-ops.ts` 1/1, `signature-ops.ts` 3/5, `encoding.ts` 4/5, `witness.ts` 3/7,
`verify.ts` 2/3, `opcodes.ts` 2/2, `asm.ts` 1/1, `checker.ts` 1/1, `script-code.ts` 1/1, `flags.ts` 2/2,
`sighash.ts` 3/4, `verify-input.ts` 1/1, `validate.ts` 1/1, `htlc-story.ts` 1/1, `htlc-data.ts` 1/1.
The 11 that got through:

| Deliberate bug | File | Now |
|---|---|---|
| SegWit v0 signs from the separator itself, not the byte after it | `eval.ts` | Caught |
| CSV's disable bit read from bit 30 instead of bit 31 | `control-ops.ts` | Caught |
| A passing tapscript signature costs 49, not 50 | `signature-ops.ts` | Caught |
| FindAndDelete also runs in SegWit v0 | `signature-ops.ts` | Caught |
| Uncompressed keys refused in legacy scripts too (relay) | `encoding.ts` | Caught |
| Tapscript budget starts at witness size + 49 | `witness.ts` | Caught |
| No 1,000-item limit on the starting tapscript stack | `witness.ts` | Caught |
| Pay-to-anchor also accepted inside P2SH | `witness.ts` | Caught |
| Witness items may be 521 bytes | `witness.ts` | Caught |
| The SIGHASH_SINGLE bug's "1" written in the wrong byte order | `sighash.ts` | Caught |
| CLEANSTACK checks `> 1` instead of `≠ 1` | `verify.ts` | Cannot be caught (below) |

None of the ten was a wrong rule in the code; the tests simply never reached those edges. Core's 1,284
script rows run with a checker whose signatures always fail, so the exact signature budget and the
signed script code after a separator were never compared. None of the 500 sighash vectors uses the
SINGLE bug. The SINGLE test signs the number one and spends a real P2PKH input with it, as on mainnet.

On the last one: an empty stack never reaches that line. Every path before it fails an empty stack with
EVAL_FALSE, and the witness path leaves exactly one item. Core has the same `!= 1`.

After the reviewer tests: 51 of 52, and the 52nd cannot be caught.

## Browser check (playground section 12, built page)
- Start builds 117 blocks in 1.6 s. Back and Next move through the steps, each with the right route,
  amounts, expiries and tries; the tries wrap at 375 px with no sideways scroll.
- The stepper lists all 14 recorded spends. "Wrong secret" stops at OP_EQUALVERIFY with Core's text,
  and Step and Run turn off at the end. The live region reads each step aloud.
- The sandbox runs `2 3` / `ADD 5 EQUAL` and the 10,000-character worst cases in under 0.1 s each.
- All 20 controls have names; keyboard focus uses the site-wide `:focus-visible` ring. Light and dark
  themes both work. No console errors.
- Setup pauses while the tab is hidden, because it waits for animation frames, and carries on when the
  tab is shown again. Not a bug, but worth knowing.
- Not tested: real screen-reader output.

## Follow-ups (not fixed; none of them blocks the milestone)
1. Legacy signature hash with a cut-off final push: Core writes the script code only up to the broken
   push; this code keeps the broken tail. Such a script can never pass, so only the error name differs
   (for example a failed CHECKSIGVERIFY instead of BAD_OPCODE).
2. Three catch-all blocks turn any exception into a normal script failure: `errorName` (UNKNOWN_ERROR,
   like Core's `catch (...)`), `checkECDSA` (false) and the Schnorr sighash (SCHNORR_SIG_HASHTYPE). A
   programming bug there would look like a bad signature. They could catch only the expected errors.
3. `docs/htlc-results.json` splits long hex into chunks to stay under the line limit. The tests join
   them, but the file is awkward to read.
4. `verifyTaproot` stays as a thin wrapper for old callers; it could go once nothing uses it.
5. The mempool keeps Core v28/v29's two script error codes; v30+ uses one. The README says so.
6. Still open from earlier reviews: the fork rule uses a fixed height, not MTP; line endings are mixed in
   the working copy.
