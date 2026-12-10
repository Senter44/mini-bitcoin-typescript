# Milestone 8 review (simulated network): Claude (Opus 5.5), 2026-12-10

Brief: [simulation-brief.md](simulation-brief.md). Codex's report: [simulation-codex-report.md](simulation-codex-report.md).

## Verdict: **Approved**, after two small reviewer fixes and seven reviewer tests

The simulation is correct. I rebuilt the whole scenario with my own script and got the same block hashes,
balances and mempools. I fixed two display bugs (3 lines of source, 1 line of CSS) and added 7 tests for
gaps that the planted bugs found.

## What I checked myself
| Check | Result |
|---|---|
| `npm run typecheck` | Pass |
| `npm run coverage` | 1,457 / 1,457 pass, 29 files (+88 from Codex, +7 from the reviewer); 99.32 / 98.59 / 100 / 99.77%. Lowest new file: `journey-cheats.ts` at 85.7% branches |
| `npm run playground:build` | JS 160.09 kB (65.21 kB gzip), under the 100 kB budget. CSS 8.15 kB |
| `console` in `src/`, `any`, lines over 110 characters | None (`validate.ts:29` is exactly 110) |
| Existing `src/` | Changed only where the brief said: `block.ts` (PoW limit parameter, `findWitnessCommitment`), `keys.ts` (`keyFromWords` moved here), `index.ts` (exports) |
| Read every new and changed file | Done (notes below) |
| CLI `play journey` | Runs in about 5 s; numbers match my own run (below) |
| Mining tries over 117 blocks | Mean 270.8, median 203 (the toy target expects about 256) |
| Git | Untouched at `395f8ac`. Codex did not run git |

## Independent check of the scenario
My script used only the public API, plus `node:crypto` for its own hashing:
- Same block hashes: 112 `00bdff15…dcab1`, 115a `00a7b812…31915`, 115b `00410dd0…359aa`, 116 `00597124…41b8e`.
- Race: tips `00a7b812` / `00410dd0` / `00410dd0`. After block 116, N2 and N3 put payment X back in the
  mempool (0, 1, 1 returned).
- All 117 active-chain headers pass my own proof-of-work and merkle checks.
- UTXO total 580,000,000,000 sat = 116 × 50 BTC, so every fee went back to a miner.
- Block 112: 3,710 WU, fees 10,857, coinbase 5,000,010,857 = 50 BTC + fees. Only busy-1 waited.
- Bob `bcrt1qqcrl9zy7merupfkhqksp0eqs0u40mdszh6f2g7`; balances Bob 300,000, Alice 699,013.
- Final mempools 0 / 1 / 1, with X waiting in N2 and N3.

## Code notes
- `SnapshotMap` keeps the UTXO set immutable; every block makes a new snapshot.
- Reject codes match Bitcoin Core's names. Codex added one more, `decode-failed`, for bytes that do not
  parse. That is reasonable: the brief had no code for it.
- Fork choice goes by total work, and the first block seen wins a tie. A reorg takes off the losing
  blocks, adds the new ones, and puts the losing branch's payments back in the mempool.
- `checkProofOfWork(header, powLimit = MAINNET_POW_LIMIT)` keeps old callers unchanged.

## Mutation test (50 deliberate bugs, one at a time, then restored)
Codex's tests caught 43 of 50: validate 12/13, utxo 4/4, coinbase 2/3, params 1/1, chain 9/9,
mempool 5/6, wallet 6/7, miner 2/5, block 2/2. The 7 that got through:

| Deliberate bug | File | Now |
|---|---|---|
| BIP 34: only the height push's length byte is checked | `validate.ts` | Caught by a reviewer test |
| A zero txid counts as a null outpoint whatever its vout | `coinbase.ts` | Caught by a reviewer test |
| An output of exactly 294 sat counts as dust | `mempool.ts` | Caught by a reviewer test |
| Change of exactly 294 sat is dropped | `wallet.ts` | Caught by a reviewer test |
| Fee-rate selection stops at the first entry that does not fit | `miner.ts` | Caught by a reviewer test |
| The block template stops at the first payment that does not fit | `miner.ts` | Caught by a reviewer test |
| Equal fee rates: the sort returns 1 instead of 0 | `miner.ts` | Cannot be caught: V8's sort only checks "below zero", so 0 and 1 give the same order |

After the reviewer tests: 49 of 50, and the last one is harmless.

## Browser check (playground section 07, built page)
- Start mines the 110 setup blocks with a progress bar. Then Back and Next move through 23 steps: Bob's
  address (14), block 112 with fees (18), the split (21: N1 `00a7b812`, N2 and N3 `00410dd0`), the reorg
  (22: "1 dropped · 2 added · 1 returned" on N2 and N3), and seven cheat buttons (23), each showing its
  reject code.
- No console errors.
- **Bug, fixed:** the cheat button row did not wrap. At a 375 px phone width the page became 709 px wide.
  After the fix there is no sideways scroll at 375 px.
- **Bug, fixed:** step 23 repeated step 22's reorg lines, which looked like a second reorg. The CLI
  showed the same problem.
- Slow: setup takes about 30–40 s in the browser, against about 4 s in Node. The page redraws about
  3 times a second during setup. It works, but feels heavy (follow-up 1).
- When the tab is hidden, setup pauses and goes on when the tab is shown again. That is normal browser
  behaviour.
- Not tested: reduced motion and real screen-reader output.

## Reviewer changes
1. `src/sim/journey-data.ts`: clear `ctx.results` after each step, so a step shows only its own
   broadcasts. `ctx` is the journey's working state, which Codex already reassigns; the frozen step
   objects stay immutable.
2. `playground/styles.css`: `flex-wrap: wrap` on `.actions`.
3. `test/sim-review.test.ts`: 7 tests, 6 for the planted bugs above and 1 for the repeated reorg.

## Follow-ups (not fixed; none of them blocks the milestone)
1. The browser setup is slow. Mine fewer blocks per frame, or mine in a Web Worker.
2. The live status region changes on every animation frame during setup, which would flood a screen
   reader. Announce only the start and the end.
3. The CLI race step prints only heights ("tip 115" three times), so the split does not show. Print a
   short hash, as the page does.
4. The CLI prints the internal flag `milestone: true`, and says "1 confirmations".
5. The cheat "Spend one coin twice in a block" puts the same transaction in twice. Two different
   payments of one coin would show the idea better. The reject code is still the right one.
6. The cheat buttons show results computed during the run and do not run anything new. That is fine for
   teaching, but the page could say so.
7. Smaller notes:
   - `dustThreshold` knows only P2PKH and P2WPKH (P2SH 540, P2WSH and P2TR 330 are missing).
   - The wallet uses 294 sat as change dust even for P2PKH change, where it should be 546.
   - Sending a transaction that is already in the mempool returns `txn-mempool-conflict`. Core says
     `txn-already-in-mempool`.
   - A negative output value reports `bad-txns-vout-toolarge`. Core says `bad-txns-vout-negative`.
   - Every tip change rebuilds the mempool and checks its scripts again.
   - A UTXO snapshot is kept for every block.
   - The transaction count for 253 or more transactions (`countExtra`) is untested.
