# Milestone 11 review (Taproot): Claude (Opus 5.5), 2026-12-11

Brief: [taproot-brief.md](taproot-brief.md). Codex's report: [taproot-codex-report.md](taproot-codex-report.md).

## Verdict: **Approved**, after a reviewer speed fix and four reviewer tests

Schnorr signing and verification, the tree, the tweak, the control block, the BIP 341 signature message and
the tapscript checks all match BIP 340/341/342 and Bitcoin Core's error text. My own Taproot code agrees
with Codex's on the three story spends and on 6,000 broken copies of them. Codex's tests caught 50 of 54
planted bugs; my new tests catch 3 more, and the last one cannot be triggered by any signature anyone can
build. One test failed whenever all tests ran at once; a faster point multiply fixes that and makes every
experiment much faster. Milestones 8–10 are byte-for-byte unchanged.

## What I checked myself
| Check | Result |
|---|---|
| `npm run typecheck` | Pass |
| `npm test` (default workers) | Before the fix: 1 fail (Taproot story 6.0 s against a 5 s limit). After: 1,709 / 1,709 pass, 51 files, 8.2 s |
| `npm run coverage` | 1,709 / 1,709 pass (+169 from Codex, +4 from the reviewer); 99.30 / 98.31 / 100 / 99.74% |
| `npm run playground:build` | JS 205.78 kB (80.20 kB gzip), under the 100 kB budget. CSS 11.05 kB |
| `console` in `src/`, `any`, new lines over 110 characters | None |
| Read every new and changed file | Done (notes below) |
| CLI `play taproot` | Every number matches Codex's report and `taproot-results.json` |
| Milestones 8–10 | `simulation-`, `upgrade-` and `difficulty-results.json` have the same SHA-256 as before Codex started |
| Test data | `test/fixtures/taproot.json` has the same SHA-256 as when I wrote it |
| Git | Untouched at `c0a312e`. Codex did not run git |

## Independent check of the story
Before Codex started, my own calculator (`m11-lib.mjs`, not committed, written from the BIPs) passed all
19 BIP 340 vectors, BIP 341's 7 trees and 7 key-path signatures, and both mainnet transactions from block
709,635. It also produced every story number in the brief. After Codex finished, my script
(`m11-crosscheck.mjs`, not committed) used the project only to build the three story spends:
- My parser gives the same txid, weight, vsize, witness sizes and output as `taproot-results.json`.
- My verifier accepts all three spends.
- 6,000 broken copies (bit flips, cut or extra items, added hash-type bytes, annexes, swapped items, wrong
  control bytes, wrong amounts): both verifiers gave the same answer every time, word for word. Reasons
  seen: bad signature, signature size, hash type, control block size, hash mismatch, empty witness, stack
  size and cleanstack.
- A fresh `runTaproot()` equals `taproot-results.json` exactly.

## Code notes
- `schnorrSign` follows BIP 340: secret negated for odd y, aux mixed in, nonce negated for odd R, then a
  self-check. `schnorrVerify` returns `false` for every malformed input instead of throwing.
- `checkTaprootCommitment` checks the size first, hashes the leaf with `control[0] & 0xfe`, walks the path,
  and compares both the x and the parity of the output key. A bad internal key also gives
  "Witness program hash mismatch", as in Core.
- `taprootSigMsg` includes the epoch byte, and every aggregate uses single SHA-256 with compact sizes. All
  seven hash types, the annex and SINGLE-without-output follow BIP 341. Claude's extra vectors pass.
- `verifyTaproot` follows Core's order: annex, key path or script path, control block, leaf version, then
  the template. The first key pairs with the top witness item. Cleanstack is checked before the true/false
  result. An explicit `0x00` hash-type byte is rejected.
- Only native version-1, 32-byte programs are Taproot. P2SH-wrapped v1 and unknown versions are still
  rejected, and the README lists that as a limit.
- `checkSpends` now passes every spent output in input order. Its reject message is unchanged, so
  milestone 8's results stay identical. P2TR dust is 330.
- The wallet computes the fee before signing; this works because DEFAULT Schnorr signatures are always
  64 bytes.

## Reviewer changes
- `src/point.ts`: `multiply` now uses Jacobian coordinates inside, so it needs one modular inverse instead
  of one per step. `add`, `double` and the public API are unchanged, and `point()` still checks the final
  result. One multiply: 13.2 ms → 1.2 ms (about 11× faster). `runTaproot()`: 1.9 s → 0.6 s.
  Full `npm test`: 31 s → 8 s. In the built page, setup now takes 1.1 s for Taproot, 1.8 s for Journey
  (it was 30–40 s; this closes follow-up 1 of the milestone 8 review), 2.2 s for Upgrade and 1.4 s for
  Difficulty.
- `test/taproot-review.test.ts`: 4 tests. Three are for the planted bugs below; the fourth checks the fast
  `multiply` against plain affine double-and-add.
- `docs/taproot-codex-report.md`: I restored Codex's full 143-line report. My run command had written
  Codex's short final message over it, so I rebuilt the report from Codex's own script in its log, with
  the timing it measured.

## Why the speed fix
The story test checks that `runTaproot()` finishes in under 5 s. Alone, it took 1.9 s. With 15 test workers
on 8 cores it took 6.0 s; Codex measured 7.9 s. GitHub's CI machine is slower than this PC: in milestone
10's CI run, the upgrade story's test file took 4.4 s. So it would very likely have failed there too.
The cause was milestone 1's affine multiply: each of about 384 steps does a modular inverse. The story
needs 91 multiplies; they took 1.2 s of its 1.9 s.

## Mutation test (54 deliberate bugs, one at a time, then restored)
Codex's tests caught 50 of 54: `taproot.ts` 11/12, `sighash.ts` 10/10, `verify-taproot.ts` 13/13,
`schnorr.ts` 7/9, `taproot-wallet.ts` 4/4, `verify-input.ts` 2/2, `validate.ts` 1/1, `mempool.ts` 1/1,
`address.ts` 1/1, `script.ts` 0/1. The 4 that got through:

| Deliberate bug | File | Now |
|---|---|---|
| Sibling order reversed inside a left subtree | `taproot.ts` | Caught by a reviewer test |
| `liftX` accepts any length | `schnorr.ts` | Caught by a reviewer test |
| `isP2TR` skips the 32-byte push check | `script.ts` | Caught by a reviewer test |
| `schnorrVerify` accepts s ≥ N | `schnorr.ts` | Cannot be caught (below) |

On the last one: s + N fits in 32 bytes only when s is below about 2¹²⁸. Nobody can build a valid
signature with such a small s, so no test can show the difference. The check stays, because BIP 340
requires it.

The first one was a real gap. BIP 341's vectors only nest on the right side, and the 128-level test repeats
one leaf, so every sibling hash was the same. A wrong path order would have broken script spends for any
tree that is deeper on the left.

After the reviewer tests: 53 of 54, and the 54th cannot be caught.

## Browser check (playground section 10, built page)
- Start builds 104 blocks with a progress bar. Back and Next move through 10 steps, each with the right
  summary and numbers.
- The address picture shows the internal key, tweak, output key, address, root and both leaves.
  "Inspect" on each spend card changes the picture to that spend's view (shown, hash only, private plan).
- All seven rule buttons open and close their answer and show the right code and reason.
- No sideways scroll at 375 px. No console errors.
- Not tested: real screen-reader output.

## Follow-ups (not fixed; none of them blocks the milestone)
1. `verifySpend` takes both `prevout` and `prevouts`. A caller could pass two that disagree; then the key
   comes from one and the signature message from the other. The node always passes matching ones. It could
   check that `prevouts[inputIndex]` equals `prevout`.
2. On the last step (the seven checks), the picture still shows Carol and Dave's view from the step before.
   The checks are about all three coins.
3. `test/sim-taproot-regression.test.ts` checks milestone 10's results, not Taproot's. A comment says so,
   but the file name is confusing. Taproot's own results are checked in `sim-taproot.test.ts`.
4. Still open from earlier reviews: the fork rule uses a fixed height, not MTP; line endings are mixed in
   the working copy.
