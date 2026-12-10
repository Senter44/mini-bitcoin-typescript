# Milestone 10 review (difficulty and time): Claude (Opus 5.5), 2026-12-11

Brief: [difficulty-brief.md](difficulty-brief.md). Codex's report: [difficulty-codex-report.md](difficulty-codex-report.md).

## Verdict: **Approved**, after small reviewer fixes and three reviewer tests

The retarget formula, the compact rounding and the four time rules match Bitcoin Core. My own script
re-hashed all 144 story headers and re-derived every block's bits, time and proof of work: 1,066 of 1,066
checks passed. Codex's tests caught 36 of 40 planted bugs; my three new tests catch 3 more, and the last
one cannot change any result. Milestones 8 and 9 are byte-for-byte unchanged.

## What I checked myself
| Check | Result |
|---|---|
| `npm run typecheck` | Pass |
| `npm run coverage` | 1,536 / 1,536 pass, 40 files (+45 from Codex, +3 from the reviewer); 99.30 / 98.46 / 100 / 99.69% |
| `npm run playground:build` | JS 185.47 kB (73.60 kB gzip), under the 100 kB budget. CSS 9.92 kB |
| `console` in `src/`, `any`, new lines over 110 characters | None |
| Read every new and changed file | Done (notes below) |
| CLI `play difficulty` | Runs in about 2 s, including the TypeScript compile. Every number matches Codex's report |
| Milestones 8 and 9 | `simulation-results.json` and `upgrade-results.json` have the same SHA-256 as before Codex started |
| Git | Untouched at `eb4ad09`. Codex did not run git |

## Independent check of the story
My script (`m10-review.mjs`, not committed) used the project only to run the story and read the stored
headers. It hashed each 80-byte header itself with `node:crypto` and used its own retarget, compact and
median code, written from Core's `pow.cpp`, `arith_uint256.cpp` and `chain.h`. 1,066 of 1,066 checks
passed:
- All 144 headers hash to the recorded hash, link to the block before, and meet their own target.
- Every block's bits equal my calculation: parent bits between retargets; at each 16th block, the
  15-gap span, clamped to 2,400–38,400 s, multiply then divide, capped at the easiest target.
- Every time is after the median of the last 11 and at most 7,200 s ahead of the miner's clock.
- Clock = previous clock + ⌊tries × 600 / hashrate⌋ for every block. Honest blocks use
  `max(MTP + 1, clock)`; from block 97 the warp miner uses `clock + 7200` at each period's last block and
  `MTP + 1` everywhere else.
- The first block that breaks BIP 94 is exactly 112. N2 stays at 111; N1 reaches 144.
- Every period average, retarget span and factor, and every number in `difficulty-results.json`.
- The five rule checks give `bad-diffbits`, `high-hash`, `time-too-old`, `time-too-new`, then
  `accepted` for the same bytes one second later.

What the story shows:
- difficulty ×1.00 → ×1.33 → ×1.75 → ×2.27 while the miners are doubled;
- 257 minutes between blocks after the crash, then two 4× limits in a row (blocks 64 and 80);
- during the warp, header-time averages of 26 → 38 → 41 minutes while real blocks come every
  18 → 8.6 → 2.5 minutes;
- at block 144 difficulty is at the easiest allowed target, and the header time is 8 h 10 min behind
  the real clock.

## Code notes
- `nextTarget` clamps, multiplies the parent's target, floor-divides and then caps, all in BigInt.
  `targetToBits` is Core's `GetCompact`, including the sign-bit shift. Both real mainnet retargets
  (blocks 32,256 and 840,672) are tests.
- `nextWorkRequired` and `parentMtp` walk the block's own branch. `segwitStateForChild` now shares
  `parentMtp` instead of keeping its own copy of the 11-block walk.
- Header checks now run in Core's order: proof of work against the block's own bits, then `bad-diffbits`,
  then the time rules. This closes follow-up 5 of the milestone 9 review.
- `time-too-new` is never stored: a node keeps only blocks it accepted, so the same bytes pass later.
- Old params set `powNoRetargeting`, and the template's default time is the old fixed schedule whenever
  that is above `MTP + 1` (always, in milestones 8 and 9). That is why their bytes are unchanged.
- Codex also made the three small fixes from the milestone 9 review: step 14's "equal work" text,
  section 07's live region (phase changes only), and "1 confirmation".

## Reviewer changes
- `test/sim-difficulty-review.test.ts`: 3 tests, for the planted bugs below.
- `src/sim/params.ts`: Core's names for the two time limits, `MAX_TIMEWARP` (600) and
  `MAX_FUTURE_BLOCK_TIME` (7,200), now used in `block-rules.ts`, `difficulty-data.ts` and
  `difficulty-checks.ts` instead of bare numbers.
- `scripts/difficulty.ts`: retargets print as "1.33× harder" or "4.00× easier", not "×0.250001 harder".
- `README.md`: one limit line about noisy 16-block periods (below), and "mainnet has none today".
- Codex's report: links made relative to `docs/`, so they open from GitHub.

## Mutation test (40 deliberate bugs, one at a time, then restored)
Codex's tests caught 36 of 40: `difficulty.ts` 8/8, `block-rules.ts` 8/8, `difficulty-data.ts` 5/5,
`miner.ts` 3/3, `difficulty-checks.ts` 3/3, `difficulty-story.ts` 1/1, `clock.ts` 3/4, `chain.ts` 3/5,
`block.ts` 2/3. The 4 that got through:

| Deliberate bug | File | Now |
|---|---|---|
| Compact size as `floor(bits / 8) + 1` instead of `ceil(bits / 8)` | `block.ts` | Cannot change any result: the sign-bit shift gives the same bits |
| The miner's default time never moves past the template time | `clock.ts` | Caught by a reviewer test |
| BIP 94 compares with the active tip's time, not the block's own parent | `chain.ts` | Caught by a reviewer test |
| SegWit's start-time median comes from the active tip, not the block's own branch | `chain.ts` | Caught by a reviewer test |

The last one is in code Codex changed in this milestone. It was correct, but no test would have noticed
if it broke: the story never has a side branch whose median differs from the main chain's.

After the reviewer tests: 39 of 40, and the 40th is the harmless one.

## Browser check (playground section 09, built page)
- Start mines 144 blocks with a progress bar; then Back and Next move through 12 steps. With the page's
  frame timer replaced by a zero-delay one (the browser pane was hidden, which slows frames), setup took
  3.8 s.
- The live region changed 13 times during setup: once per phase, plus "Setup complete".
- The period chart shows two labelled bars per period with a 10-minute line at one sixth of the width.
  During the warp the real-clock bars shrink while the header-time bars grow.
- All five rule buttons show the right code. They wrap to five rows at 375 px.
- No sideways scroll at 375 px or 500 px. No animations, so reduced motion changes nothing. No console
  errors.
- Section 07: setup now announces 14 times instead of once per frame, and Bob's row says
  "1 confirmation".
- Not tested: real screen-reader output.

## Follow-ups (not fixed; none of them blocks the milestone)
1. **The story is noisy.** 16-block periods carry a lot of luck. In this run, period 0 happened to be fast
   (8.0 min), so difficulty rose ×1.33 just as the miners doubled, and blocks stayed near 8 minutes
   instead of visibly speeding up. The difficulty column still shows the lesson. I tried 3× and 4× jumps:
   both speed blocks up, but 3× then overshoots to 26 minutes and 4× hits the 4× limit at block 32,
   which blurs the later "clamped" step. The README now explains this.
2. Display code repeats story numbers. `difficulty-data.ts` repeats the 15-gap span, the 2,400–38,400 s
   clamp and the 9,600 s timespan for its retarget rows, and `periods()` repeats the 256/512/32 hashrate
   table from `difficulty-story.ts`. Changing the story means editing both places.
3. `mineTimed`'s default time is `max(template time, clock)`, and the template time uses the old fixed
   schedule as a floor. A chain that runs ahead of schedule would get times ahead of the real clock. The
   story always passes its own time rule, so it is not affected.
4. The CLI prints the latest retarget on every step, so the `checks` step repeats block 144's.
5. Still open from milestone 9: the fork rule uses a fixed height, not MTP; line endings are mixed in
   the working copy (a `.gitattributes` file would make the rule explicit).
