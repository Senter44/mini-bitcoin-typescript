# Milestone 9 review (rule upgrades): Claude (Opus 5.5), 2026-12-10

Brief: [upgrade-brief.md](upgrade-brief.md). Codex's report: [upgrade-codex-report.md](upgrade-codex-report.md).

## Verdict: **Approved**, after one reviewer fix and six reviewer tests

The voting rules match Bitcoin Core. I replayed the whole vote with my own script, which recomputed every
block's hash and voting state from the raw header bytes. All 101 blocks matched, and so did all 117 hashes
recorded for milestone 8. I removed one special case that Codex had added (below). Codex's tests caught
35 of 40 planted bugs; my new tests catch the other 5.

## What I checked myself
| Check | Result |
|---|---|
| `npm run typecheck` | Pass |
| `npm run coverage` | 1,488 / 1,488 pass, 35 files (+25 from Codex, +6 from the reviewer); 99.34 / 98.46 / 100 / 99.73% |
| `npm run playground:build` | JS 174.02 kB (69.83 kB gzip), under the 100 kB budget. CSS 9.01 kB |
| `console` in `src/`, `any`, lines over 110 characters | None (`validate.ts:29` is exactly 110) |
| `test/style.test.ts` | Only new files added to its lists; no rule loosened |
| Read every new and changed file | Done (notes below) |
| CLI `play upgrade` | Runs in about 2.7 s, including the TypeScript compile. Every number matches Codex's report |
| Git | Untouched at `f29cc08`. Codex did not run git |

## Independent check of the scenario
My script (`m9-review.mjs`, not committed) used the project only to build and pass blocks around. It did
its own hashing with `node:crypto` and its own BIP 9 state machine, written from Core's `versionbits.cpp`.
18 of 18 checks passed:
- All 101 vote-phase header hashes equal the node's hashes.
- Every stored voting state equals my calculation: STARTED from 16, LOCKED_IN from 64, ACTIVE from 80.
  Signal counts in periods 1–4: 8, 11, 12, 12.
- The old node follows the same chain and tracks no deployment.
- **Branches:** on one node, a branch with 16/16 signals at the timeout boundary locks in, and a branch
  with 0/16 fails. So the state belongs to each branch, and lock-in wins over timeout, as in Core.
- Payment: 223 bytes with witness, 113 without, same txid. Fee 282 = 2 sat/vB × 141 vB. Change
  4,998,999,718.
- Big block: 1,000,231 stripped bytes. Too big for 4,000,000 WU (×4 = 4,000,924), fits 8,000,000 WU,
  and is over the 1,000,000-byte fork-block rule. Weight = 3 × stripped + total.
- Heal: the old node drops 1 block, adds 2, and returns 0 payments. The theft does not come back,
  because its old mempool treats a witness-coin spend as nonstandard.
- Final: N1 and N3 on `00301a03…`, N2 on `00ae86da…`. Bob has 1,000,000 sat on both chains.
- The five cheats give `unexpected-witness`, `no-witness-yet`, `script-verify-failed`,
  `bad-txns-nonstandard-inputs` and `decode-failed`, and none changes its node.
- All 108 hashes in `upgrade-results.json` and all 117 in `simulation-results.json` reproduce.

## Code notes
- `versionbits.ts` follows Core: the state changes only on the first block of a period, MTP uses the
  last 11 timestamps (upper median near genesis), and miners signal in STARTED and LOCKED_IN.
- `segwitStateForChild` walks the block's own parents, so two branches can be in different states.
- The mempool uses the state of the *next* block, as Core does. At the activation boundary, a witness
  payment is accepted while the tip is still LOCKED_IN.
- Old nodes get stripped bytes (`relay.ts`), so the txid, merkle root and block hash stay the same. Raw
  witness bytes sent to an old node fail to decode.
- Before activation, witness programs are anyone-can-spend (`verifySpend(..., { witness: false })`),
  which is exactly why the theft works on old software.
- The theft goes straight into the old miner's block, because no mempool would accept it. A real miner
  can do the same.
- Codex also made the speed fix from the brief: a reorg now checks only the newly added blocks' txids,
  using txids stored with each block.

## Reviewer change: one special case removed
Codex reported one deviation: for always-active chains with a weight cap below 4,000,000, it skipped the
new stripped-size check (`bad-blk-length`) and kept only the weight check (`bad-blk-weight`). It did
this so an old milestone 8 test, which sets the cap to 100 WU, still saw `bad-blk-weight`.

Core always checks the stripped size first. With a cap of 100, Core says `bad-blk-length`. So the special
case made the simulation disagree with Core. I removed it from `block-rules.ts` (4 lines) and split the old
test in `sim-consensus.test.ts` in two:
- a cap one unit below the block's weight: only the witness bytes are over, so `bad-blk-weight`;
- a cap of 100: `bad-blk-length`.

The upgrade story and every milestone 8 hash are unchanged.

Other reviewer changes: `test/sim-upgrade-review.test.ts` (5 tests, for the planted bugs below), and in
Codex's report a full local file path replaced by a relative link.

## Mutation test (40 deliberate bugs, one at a time, then restored)
Codex's tests caught 35 of 40: versionbits 10/10, chain 6/10, block-rules 5/6, relay 3/3, mempool 2/2,
verify-input 2/2, miner 3/3, coinbase 2/2, genesis 1/1, upgrade 1/1. I left out bugs that cannot change
any result, for example reversing the timestamps before they are sorted. The 5 that got through:

| Deliberate bug | File | Now |
|---|---|---|
| The vote count also includes the block just before the period | `chain.ts` | Caught by a reviewer test |
| Median time past uses the last 10 block times instead of 11 | `chain.ts` | Caught by a reviewer test |
| The minimum activation height is compared with the parent's height | `chain.ts` | Caught by a reviewer test |
| After a reorg, the mempool keeps witness payments though the new branch has no SegWit | `chain.ts` | Caught by a reviewer test |
| A payment counts as "with witness" only if every input has one | `block-rules.ts` | Caught by a reviewer test |

The scenario cannot show the first one, because the block before each period is always miner two's and
never signals. The third needs a minimum activation height above zero, like Taproot's.

After the reviewer tests: 40 of 40.

## Browser check (playground section 08, built page)
- Start mines 105 blocks with a progress bar; then Back and Next move through 17 steps. The vote chart
  has seven rows of 16 cells, with text in each cell (G, 1 or 2) and a line at 12 of 16.
- The live region changed 15 times during setup: once per phase, not once per block. That fixes
  milestone 8's follow-up 2 for this section.
- All five cheat buttons show the right node and code.
- No sideways scroll at 375 px or 515 px. No console errors.
- Hard-fork step: block 104 shows 1,000,267 bytes with witness, 1,000,231 without, 4,000,960 WU; N1 and N3
  reject it with `bad-blk-length`.
- Speed: the browser tab was hidden, which slows animation frames to one every 2–3 s. For testing only,
  I replaced the page's frame timer with a zero-delay one: setup then finished in 1.9 s. In Node the
  slowest single step is the payment (about 0.4 s); the whole story takes 1.1–2.2 s.
- Not tested: reduced motion and real screen-reader output.

## Follow-ups (not fixed; none of them blocks the milestone)
1. Step 14's text says the original chain has "more work", but at block 104′ the two chains have equal
   work. Only step 15 has more work.
2. The fork-block rule uses a fixed height (104). The real 2017 split used a median-time-past trigger.
   The README already says the hard fork is a model.
3. Section 07 (journey) still announces every mining frame (`journey.ts:81`), and its page and CLI still
   say "1 confirmations". Section 08 does both correctly.
4. Line endings are mixed in the working copy: `chain.ts` has Windows endings, most files do not. Git
   stores all of them with Unix endings (`core.autocrlf=true`), so the repository is fine. A
   `.gitattributes` file would make that explicit.
5. Smaller note, from milestone 8: `headerChecks` tests the difficulty bits before proof of work. Core
   checks proof of work first. Each bad block still gets a reject code; only the order differs.
