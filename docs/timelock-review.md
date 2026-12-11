# Milestone 12 review (fee bumps and time locks): Claude (Opus 5.5), 2026-12-11

Brief: [timelock-brief.md](timelock-brief.md). Codex's report: [timelock-codex-report.md](timelock-codex-report.md).

## Verdict: **Approved**, after three reviewer tests and two small wording changes

Finality (BIP 113), relative locks (BIP 68), CLTV, CSV and full replace-by-fee all follow Bitcoin Core
v32.1, including its error codes and texts. Every story number matches what my own checker worked out
before Codex started. On 250,000 random cases, Codex's rules and my separate rules gave the same answer
every time. Codex's tests caught 43 of 47 planted bugs; my three new tests catch three more, and the last
one changes no answer, so no test can catch it. Milestones 8–11 are byte-for-byte unchanged.

## What I checked myself
| Check | Result |
|---|---|
| `npm run typecheck` | Pass |
| `npm run coverage` | 1,817 / 1,817 pass, 59 files (+105 from Codex, +3 from the reviewer); 99.38 / 98.47 / 100 / 99.77% |
| `npm run playground:build` | JS 223.60 kB (85.48 kB gzip), under the 100 kB budget. CSS 12.56 kB |
| `console` in `src/`, `any`, new lines over 110 characters | None |
| Read every new and changed file | Done (notes below) |
| CLI `play timelocks` | Every number matches Codex's report and `timelock-results.json` |
| Milestones 8–11 | `simulation-`, `upgrade-`, `difficulty-` and `taproot-results.json` are unchanged in git |
| Test data | `test/fixtures/timelocks.json` has the same size and time stamp as when I wrote it, before Codex started |
| Git | Untouched at `41b8bbd`. Codex did not run git |

## Independent check
Before Codex started, my own script (`m12-story.mjs`, not committed) used the project's wallet and miner
only for sizes and applied my own copies of Core's rules. It produced every number in the brief. Codex's
code gives the same: funding, Alice A, Alice B and vault txids; every size and fee; block 102 at 2,588 WU;
every median time past; every try's code; the witness sizes; and the vault address.

After Codex finished, `m12-fuzz.mjs` (not committed) compared Codex's compiled rules with mine on random
inputs: 200,000 cases for `isFinalTx`, `sequenceLocks`, `sequenceLocksPass`, `checkLockTimeVerify` and
`checkSequenceVerify` (signed and unsigned versions, all flag bits, heights and dates on both sides of
500,000,000), and 50,000 fee-rate diagrams. No differences. Every outcome (final, not final, ok, both
error texts, better, worse, unordered) came up thousands of times.

## Code notes
- `src/timelock.ts` follows Core line by line. The parser stores the version as a signed int32, so BIP 68
  and CSV compare `version >>> 0`, as Core's `static_cast<uint32_t>` does. CSV checks "negative" before
  the disable bit, so −2 fails as in Core.
- `compareDiagrams` is a faithful port of Core's `CompareChunks`, with BigInt cross products and weight
  as the size. `checkReplacement` runs rule 5, then 3, then 4, then 6, as Core does.
- `checkRelay` checks `non-final` before the duplicate checks, and `non-BIP68-final` only when every coin
  exists, so a missing coin still reports `bad-txns-inputs-missingorspent`. Reorg rebuilds never replace.
- Blocks check finality for every transaction, the coinbase included, before `bad-cb-height`, and BIP 68
  before each `checkSpends`. `lockContext` walks the parent's own branch, so side branches use their own
  median times. A test checks this.
- The tapscript lock template parses the 36-byte suffix, insists on the minimal number push, and runs the
  lock check before any signature check, so a bad signature with an unmet lock reports the lock.
- New wallet options default to version 2, sequence `0xffffffff` and lock time 0, so old payments are
  byte-for-byte the same.

## Reviewer changes
- `src/sim/replacement.ts`: the two "insufficient fee" reasons now show the numbers, for example "Extra
  fee 100 sat is below the 141 sat needed (1 sat/vB × 141 vB)." Before, both cheap bumps said the same
  thing and the page could not show why. Three rows of `docs/timelock-results.json` changed to match.
- `playground/ui/timelocks.ts`: median times and the date lock T also show as UTC times
  (1,767,290,400 is "2026-01-01 18:00 UTC").
- `test/timelock-review.test.ts`: 3 tests, one for each catchable planted bug below.
- `README.md`: moved the Experiment 11 paragraph next to Experiments 07–10, out of "Simulation limits";
  restored the limit "wallet coin selection is largest-first only", which Codex had deleted although it is
  still true.
- `docs/timelock-codex-report.md`: links now work from the `docs` folder (`../src/…`). Codex's report
  itself was not overwritten this time: the brief told Codex not to write that file.

## Mutation test (47 deliberate bugs, one at a time, then restored)
Codex's tests caught 43 of 47: `timelock.ts` 16/17, `replacement.ts` 6/8, `mempool.ts` 5/5,
`chain.ts` 2/3, `validate.ts` 4/4, `clock.ts` 2/2, `verify-taproot.ts` 3/3, `wallet.ts` 2/2,
`taproot-wallet.ts` 1/1, `timelock-story.ts` 2/2. The 4 that got through:

| Deliberate bug | File | Now |
|---|---|---|
| CSV reads the version as signed (`0xffffffff` becomes −1, "below 2") | `timelock.ts` | Caught by a reviewer test |
| Rule 3 off by one (a fee 1 sat below the old one passes it) | `replacement.ts` | Caught by a reviewer test |
| A reorg's mempool rebuild skips the lock checks | `chain.ts` | Caught by a reviewer test |
| `CompareChunks` no longer skips a point of equal size | `replacement.ts` | Cannot be caught (below) |

The third one was a real gap. Codex tested `rebuildMempool` directly, but not that `changeTip` passes it
the lock context. Without it, a reorg to a branch with an earlier median time keeps a date-locked payment
that is no longer final. The miner then puts it in a block that every node rejects. The new test builds
exactly that reorg.

The second one only changes the message: rule 4 (extra fee ≥ size) always rejects the same payment.
The test now checks the message.

On the last one: when both diagrams have a point at the same size, Core advances past both at once. Without
that line, the next round compares a zero-width step, which always agrees with the comparison just made.
On 300,000 random diagrams with many equal sizes, both versions gave the same answer every time.

After the reviewer tests: 46 of 47, and the 47th cannot be caught.

## Browser check (playground section 11, built page)
- Start builds 126 blocks with a progress bar in 2.6 s. Back and Next move through 9 steps, each with the
  right summary, numbers and tries.
- The queue bar shows the 3,000 WU block line: three crowd payments fit, and Alice's waits. After the bump,
  Alice B leads and Alice A is marked "replaced" in text.
- The vault picture names all three paths in words, not only in colour.
- No sideways scroll at 375 px in any of the 9 steps. Light and dark themes both work. No console errors.
- Not tested: real screen-reader output.

## Follow-ups (not fixed; none of them blocks the milestone)
1. The relay order (from my brief) checks scripts before the replacement rules; Core checks the fees first.
   A too-cheap replacement with a bad signature reports the script error here, but "insufficient fee" in
   Core.
2. The diagram failure keeps Core's text. It could add the numbers too: 950 sat / 833 WU is a lower rate
   than 705 sat / 561 WU, although 950 / 209 vB looks higher.
3. The page shows the queue box on every step, even when nothing is waiting. It could hide it after
   step 4.
4. Still open from earlier reviews: the fork rule uses a fixed height, not MTP; line endings are mixed in
   the working copy (`chain.ts` has CRLF, most new files LF).
