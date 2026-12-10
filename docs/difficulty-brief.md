# Milestone 10 brief for Codex: difficulty adjustment and timestamp rules

You are Codex, building milestone 10. Afterwards Claude will read every file, run the tests, mutation-test them, and
try the page in a real browser. Before you start, read:
- `README.md`, `docs/upgrade-brief.md` and `docs/upgrade-review.md` (milestone 9 and its follow-ups);
- everything in `src/sim/`, plus `src/block.ts`;
- `playground/ui/upgrade.ts`, `scripts/upgrade.ts` and `test/sim-upgrade*.test.ts` (copy their patterns).

Work only inside this folder. There is no network access; do not install packages. Do not run git: save your files in
the folder and Claude will commit them.

## Goal
Until now every block is equally easy and exactly 600 seconds apart. Real Bitcoin gets "one block every 10 minutes"
from two rule sets, and this milestone builds both:

1. **Difficulty adjustment.** Every 2,016 blocks, nodes compare how long the last period really took with how long
   it should have taken (two weeks) and make the target harder or easier. One step can change it by at most 4×.
2. **Timestamp rules.** A block's time must be later than the median of the last 11 blocks, and at most two hours
   ahead of the node's own clock. Nothing else limits it.

The story then shows what this does:
- miners join, blocks come faster, the next adjustment makes blocks harder;
- most miners leave, blocks take hours, and the 4× limit makes recovery take several periods;
- **time-warp attack:** a miner with all the hashrate writes the lowest allowed time in every block, except the last
  block of each period, which gets the highest allowed time. The rules allow it, and difficulty falls every period.
  A second node with testnet4's fix (BIP 94) rejects the trick at the first period boundary.

Everything is in memory and deterministic, as in milestones 8 and 9. There are no payments in this story: blocks
hold only a coinbase.

## Already checked by Claude (sources and numbers)
Read from Bitcoin Core `master` on 2026-12-10 (`src/pow.cpp`, `src/arith_uint256.cpp`,
`src/test/arith_uint256_tests.cpp`, `src/validation.cpp`, `src/chain.h`, `src/node/miner.cpp`,
`src/consensus/consensus.h`, `src/kernel/chainparams.cpp`) and the BIP 94 text. Claude's own calculator reproduced
every number below.

**Retarget (`GetNextWorkRequired`, `CalculateNextWorkRequired`).**
- Only when `(parent.height + 1) % interval === 0`. Otherwise the new block uses the parent's bits.
- `interval = powTargetTimespan / powTargetSpacing` (mainnet 1,209,600 / 600 = 2,016).
- `first` = the parent's ancestor at height `parent.height − (interval − 1)`, so the span is the **first to the last
  block of the same period: interval − 1 gaps** (2,015 on mainnet). This off-by-one is real Bitcoin; keep it.
- `span = parent.time − first.time`, then clamp to `[timespan / 4, timespan × 4]` (integer division for `/ 4`).
- `target = bitsToTarget(parent.bits) × span / timespan`, multiply first, then divide (BigInt, floor).
- If `target > powLimit`, use `powLimit`. Return `targetToBits(target)`.
- `fPowNoRetargeting` (regtest) returns the parent's bits.

**Compact encoding (`GetCompact`).** `size = ceil(bitLength(target) / 8)`. If `size ≤ 3`, mantissa =
`target << 8 × (3 − size)`, else `target >> 8 × (size − 3)`. If the mantissa has bit `0x00800000`, shift it right
by 8 and add 1 to size. Result `size << 24 | mantissa`. Core's test vectors (input bits → `GetCompact(SetCompact(x))`):

| In | Out | In | Out |
|---|---|---|---|
| `0x00000000` | `0x00000000` | `0x01123456` | `0x01120000` |
| `0x00123456` | `0x00000000` | `0x02123456` | `0x02123400` |
| `0x01003456` | `0x00000000` | `0x03123456` | `0x03123456` |
| `0x02000056` | `0x00000000` | `0x04123456` | `0x04123456` |
| `0x03000000` | `0x00000000` | `0x05009234` | `0x05009234` |
| `0x04000000` | `0x00000000` | `0x20123456` | `0x20123456` |
| `0x00923456`, `0x01803456`, `0x02800056`, `0x03800000`, `0x04800000` | `0x00000000` | target `0x80` | `0x02008000` |

`0x01fedcba` and `0x04923456` are negative (`bitsToTarget` already throws), and `0xff123456` overflows.

**Two real mainnet retargets** (headers from mempool.space, checked against the raw header bytes). Mainnet:
timespan 1,209,600; powLimit `2^224 − 1` (Core's `00000000ffff…ff`; `MAINNET_POW_LIMIT` in `src/block.ts` is the
rounded `0xffff << 208`, which gives the same compact results).

| New block | First block of period (time) | Last block (time) | Span | Old bits → new bits |
|---|---|---|---|---|
| 32,256 (2009) | 30,240 (1,261,130,161) | 32,255 (1,262,152,739) | 1,022,578 | `0x1d00ffff` → `0x1d00d86a` |
| 840,672 (2024) | 838,656 (1,712,783,853) | 840,671 (1,713,969,900) | 1,186,047 | `0x17034219` → `0x170331db` |

**Simulation values** (timespan 9,600 s, powLimit = `bitsToTarget(0x207fffff)`), from `0x2000ffff` unless noted:

| Span | New bits | Span | New bits |
|---|---|---|---|
| 9,000 (16 blocks exactly 600 s apart: 15 gaps) | `0x2000efff` | 9,600 | `0x2000ffff` |
| 2,400 (timespan / 4) | `0x1f3fffc0` | 1 (clamped to 2,400) | `0x1f3fffc0` |
| 38,400 (timespan × 4) | `0x2003fffc` | 1,000,000,000 (clamped) | `0x2003fffc` |
| 38,400 from `0x201fffff` | `0x207ffffc` | 38,400 from `0x207fffff` (capped at powLimit) | `0x207fffff` |

**Timestamp and header checks (`ContextualCheckBlockHeader`), in this order,** after `CheckBlockHeader`'s proof of
work (`high-hash`, which uses the block's **own** bits and fails if the target is zero, negative, overflows or is
above powLimit):
1. `bad-diffbits`: `bits !== nextWorkRequired(parent)`.
2. `time-too-old`: `time <= MTP(parent)`, where MTP is the median of the parent and up to 10 ancestors (11 times).
   Equal is rejected.
3. `time-timewarp-attack` (only with BIP 94, testnet4): at a period's first block (`height % interval === 0`),
   `time < parent.time − 600` (`MAX_TIMEWARP = 600`). Equal to `parent.time − 600` is accepted.
4. `time-too-new`: `time > node clock + 7200` (`MAX_FUTURE_BLOCK_TIME = 2 × 60 × 60`). Equal is accepted. Core
   reports this as `BLOCK_TIME_FUTURE` and does **not** mark the block invalid: the same bytes are accepted once the
   node's clock catches up. It is the only rule that depends on the node's own clock.

**Miners (`UpdateTime`).** Core sets `time = max(MTP + 1, now)` and only moves it forward. Newer Core also respects
extra lower bounds for BIP 94 and for proposed mainnet fixes; this simulation models only `MTP + 1`.

**BIP 94** ("Testnet 4", status Deployed) adds the time-warp rule above. Its other change (taking the base bits from
the period's first block) only matters with testnet's 20-minute exception, which we do not model: every block of a
period has the same bits here, so implement only the timestamp rule. Mainnet has no time-warp fix today.

**Does the story read the same every time?** Block times depend on the hashes, so Claude ran the planned story with
300 random seeds (p10 / median / p90):

| Retarget at | Harder by | Minutes between blocks in the period that follows |
|---|---|---|
| 16 (steady period) | ×0.82 / ×1.14 / ×1.70 | 3.7 / 5.4 / 9.0 (hashrate doubled at 16) |
| 32 | ×1.18 / ×1.96 / ×2.90 | 6.5 / 10.8 / 17.7 |
| 48 | ×0.60 / ×0.99 / ×1.64 | 102 / 156 / 257 (hashrate ÷16 at 48) |
| 64 | **×0.25 in 300 of 300** (the 4× limit) | 26 / 41 / 70 |
| 80 | ×0.25 / ×0.26 / ×0.40 | 7.8 / 11.9 / 20.0 |
| 112 | ×0.43 / ×0.57 / ×0.72 | 3.9 / 6.1 / 8.9 (real clock) |
| 128 | ×0.29 / ×0.36 / ×0.43 | 1.4 / 2.2 / 3.3 (real clock) |
| 144 | ×0.30 / ×0.35 / ×0.41 | — |

The BIP 94 node rejected block 112 in 300 of 300 runs. At block 144 the header time was 4.8 / 6.0 / 7.6 hours
behind the real clock, and in 88 of 300 runs the target had reached the easiest allowed value (powLimit) and could
fall no further. Your single run will differ in the details, so **every step
summary that states a number must take it from the data**, never from this table.

## Settings
`ChainParams` gains three fields, mirroring Core:

| Field | `SIM_PARAMS` (and every params object that spreads it) | `DIFFICULTY_PARAMS` (new) | `BIP94_PARAMS` (new) |
|---|---|---|---|
| `powTargetTimespan` | 86,400 (regtest: 144 blocks) | **9,600** (16 blocks) | as `DIFFICULTY_PARAMS` |
| `powNoRetargeting` | `true` (regtest) | `false` | `false` |
| `enforceBip94` | `false` | `false` | **`true`** |

`DIFFICULTY_PARAMS` is `SIM_PARAMS` with those values (so `bits 0x2000ffff`, about 256 tries per block, powLimit
`0x207fffff`, SegWit always active). `blockSpacing` (600) is Core's `nPowTargetSpacing`. Reject params whose
timespan is not a whole multiple of the spacing. `G = genesisTime = 1,767,225,600` (2026-01-01 00:00 UTC).

**Time model.** A miner's `hashrate` is "tries per 600 seconds". At the start difficulty a block needs about 256
tries, so hashrate 256 means one block per 10 minutes on average. Mining for a block starts when its parent was found.
Try `n` (counting from 1) happens at `clock(n) = start + floor(n × 600 / hashrate)`, and the header's time for that
try is `chooseTime(clock(n))`; an honest miner uses `max(MTP + 1, clock(n))`. When try `n` succeeds, the real clock
becomes `clock(n)` and both nodes' clocks are set to it before the block is broadcast.

## What to build
- `src/block.ts`: `targetToBits(target: bigint): number`, Core's `GetCompact` for non-negative targets below 2^256
  (throw a `RangeError` otherwise).
- `src/sim/difficulty.ts`:
  - `nextTarget(lastBits, span, params)` — the pure formula above (clamp, multiply, divide, cap, encode);
  - `nextWorkRequired(node, parentHash)` — chain-aware, walking **the parent's own branch**;
  - `difficultyRatio(startBits, bits)` — how much harder than the start, for display (BigInt scaled, then Number).
- `src/sim/clock.ts`:
  - `parentMtp(node, parentHash)` — share it with `segwitStateForChild` instead of keeping two MTP walks;
  - `setClock(node, seconds)` — returns a new frozen node;
  - `mineTimed(template, { start, hashrate, chooseTime? })` — rolls the header time per try as above and returns
    `{ raw, hash, nonce, tries, clock, time }`. Changing only the header time needs no new coinbase or merkle root.
- The story: `src/sim/difficulty-story.ts` (`difficultySteps()` generator and `runDifficulty()`),
  `src/sim/difficulty-data.ts` (context, views, broadcast) and `src/sim/difficulty-checks.ts`.
- `scripts/difficulty.ts`, `playground/ui/difficulty.ts` and `playground/ui/difficulty.css`.
- Tests `test/sim-difficulty*.test.ts` and measurements in `docs/difficulty-results.json`.

## Small changes to existing code
1. `src/sim/params.ts`: the three fields and two params objects above.
2. `src/sim/chain.ts`: `NodeState` gains `clock: number | null`. `createNode` sets `null`: a node without a clock
   skips `time-too-new` (milestones 8 and 9 do not model time). `connect` passes the expected bits, the parent's MTP,
   the parent's time and the clock to the header checks.
3. `src/sim/block-rules.ts`: the header checks run in Core's order: `high-hash`, `bad-diffbits`, `time-too-old`,
   `time-timewarp-attack`, `time-too-new`, then everything that exists today, unchanged. Today `bad-diffbits` comes
   before `high-hash`; swap them (follow-up 5 of the milestone 9 review). Keep functions under 50 lines.
4. `src/sim/miner.ts`: `BlockTemplate` gains optional `bits` and `time`. `buildBlockTemplate` sets
   `bits = nextWorkRequired(node, tip)` and `time = max(MTP + 1, genesisTime + blockSpacing × height)`.
   `assembleBlock` uses them, defaulting to `params.bits` and the old formula (genesis has no parent). For milestones 8
   and 9 this gives exactly today's bytes.
5. Three small fixes from the milestone 9 review:
   - step `split-first`'s summary says the original chain has "more work", but at 104′ the work is equal;
   - section 07 (journey) updates its live region on every mining frame (`journey.ts:81`): announce only phase
     changes and the end, as section 08 does;
   - the journey page and `scripts/journey.ts` say "1 confirmations"; write "1 confirmation".
6. `src/index.ts`, `scripts/play.ts` (`difficulty` command, and in `tour`), `playground/main.ts` (section 09 and a nav
   link), `test/style.test.ts` (new files), `README.md`.

## The scenario (`runDifficulty`)
**Nodes:** N1 `DIFFICULTY_PARAMS` ("today's rules"), N2 `BIP94_PARAMS` ("with testnet4's fix"), same genesis
(`makeGenesis(DIFFICULTY_PARAMS)`), both with clocks. Every block goes to both nodes.
**Miners:** `miners` (honest) and `warp miner`, keys from `keyFromWords`, P2WPKH payouts. Mining always builds on N1.

| Step | Blocks | Hashrate (tries / 600 s) | What happens | Expected |
|---|---|---|---|---|
| `start` | 0 | — | two nodes share genesis | difficulty ×1.00 |
| `steady` | 1–15 | 256 | honest mining | about 10 min between blocks |
| `faster` | 16–31 | 512 | miners join | blocks about twice as fast; retarget at 16 is just noise |
| `adjusted` | 32–47 | 512 | the retarget at 32 reacts | about ×2 harder; back near 10 min |
| `crash` | 48–63 | 32 | most miners leave | hours between blocks |
| `clamped` | 64–79 | 32 | retarget at 64 hits the limit | exactly 4× easier (`span` clamped to 38,400); still slow |
| `recovered` | 80–95 | 32 | another big step | near 10 min again |
| `warp` | 96–111 | 32 | block 96 honest; from 97 the warp miner mines | both nodes ✓ (every block obeys the rules) |
| `boundary` | 112 | 32 | first block of the next period, time `MTP + 1` | N1 ✓ and easier; N2 ✗ `time-timewarp-attack` |
| `runaway` | 113–143 | 32 | the warp continues | N2 ✗ `prev-blk-not-found`; N1 gets easier at 128 |
| `final` | 144 | 32 | the last retarget | difficulty far below the start (say so if it is capped at powLimit); header time hours behind the real clock |
| `checks` | — | — | five rule checks, below | each code as listed |

**Warp miner's times** (blocks 97–144): the last block of a period (`height % 16 === 15`) gets
`clock(n) + 7200`, the highest time any node allows; every other block gets `MTP + 1`, the lowest. Because a
retarget measures the first and last block of the **same** period, the low first block and the high last block
make every period look much longer than it was.

**Rule checks** (record the result; do not change the nodes; keep snapshots, they are immutable). Use N1 and the
real clock as they were at tip 31, with block 32 built from N1's template. Mine each check block for its **own**
bits, so only the intended rule fails (proof of work is now checked first):

| Check | Code |
|---|---|
| Block 32 with block 31's bits | `bad-diffbits` |
| Bits easier than the proof-of-work limit (`0x2100ffff`) | `high-hash` |
| Time exactly `MTP(31)` | `time-too-old` |
| Time `clock + 7201` | `time-too-new` |
| The same bytes, with the node's clock one second later | accepted |

## The traps (get these right, and say in comments where they matter)
1. The span is the first to the last block of the **same** period: `interval − 1` gaps. Do not "fix" it.
2. Clamp first, then multiply, then divide. BigInt only; no floating point in target math.
3. The base is the **parent's** bits. Cap at powLimit **after** dividing.
4. `targetToBits` truncates, and shifts the mantissa when bit `0x00800000` is set.
5. Retarget heights: `(parent.height + 1) % interval === 0`. Genesis is the first block of period 0.
6. `nextWorkRequired` and MTP come from the block's own branch, not the active tip (as SegWit's state did).
7. `time-too-old` uses `<=`; `time-too-new` uses `>`; BIP 94 uses `<`. Write a test for each equality.
8. `time-too-new` depends on the receiving node's clock and is not permanent.
9. The block template must use the **next** block's bits; a template mined across a retarget would fail.
10. `high-hash` checks the block's own bits against powLimit before `bad-diffbits`.
11. Header times are uint32 seconds. Never write a fractional or negative time.
12. Milestones 8 and 9 stay byte-for-byte the same: `SIM_PARAMS` never retargets, and the default time is the old
    formula whenever it is above `MTP` (always true there).
13. The honest miner never makes a block that its own node rejects: `max(MTP + 1, clock)`.
14. The warp miner's high block equals `clock + 7200` exactly, so the equality must be accepted.

## Tests (write first, watch them fail, then implement)
1. `targetToBits`: every Core vector above, and `targetToBits(bitsToTarget(b)) === b` for canonical bits.
2. `nextTarget`: both mainnet retargets; every row of the simulation table; floor division.
3. `nextWorkRequired`: a non-boundary block keeps the parent's bits; 16 blocks exactly 600 s apart give `0x2000efff`;
   `SIM_PARAMS` never changes; two branches with different times get different bits on the same node.
4. Time rules: `time-too-old` at `MTP` and `MTP + 1`, also near genesis (fewer than 11 blocks); `time-too-new` at
   `clock + 7200` and `+ 7201`, then accepted after `setClock(+1)`; a node without a clock never checks.
5. BIP 94: at a boundary, `parent.time − 600` accepted and `− 601` rejected; not checked off a boundary; never on N1.
6. Order: a block that breaks two rules gets the earlier code (one test per neighbouring pair).
7. Miner: the template's bits and time; `mineTimed` rolls the time as specified, never below `MTP + 1`, and a custom
   `chooseTime` is respected.
8. The scenario: every row, the clamp at 64, N2's rejection at 112 and its frozen tip, and the five checks.
9. Milestones 8 and 9: `runJourney()` and `runUpgrade()` still equal `docs/simulation-results.json` and
   `docs/upgrade-results.json`.
10. Speed: `runDifficulty()` under 5 s in Node; `difficultySteps()` yields once per block; a browser-hash run, like
    `test/sim-upgrade-browser.test.ts`.

## Show it off
- **CLI:** `npm run play -- difficulty` prints each step in a few lines: the period's hashrate, bits, difficulty
  (`×2.23`), the average minutes between blocks by the **real clock** and by **header times**, each node's ✓/✗ and
  code, and in warp steps both clocks as UTC times. No internal flags.
- **New playground experiment "09 · Keep ten minutes":**
  - **Start** runs the setup with progress, pulling steps between animation frames, as section 08 does.
  - **Period chart:** one row per period (0–8). Each row shows, in text, the blocks, the hashrate, the difficulty,
    and two bars: minutes between blocks by the real clock and by header times, with a line at 10 minutes. Cap a bar
    at 60 minutes and print the real number. During the warp the two bars disagree; that is the point.
  - **Two clocks:** for the current block, the header time and the real clock, and the gap between them.
  - **Nodes:** two chips with ✓/✗, tip height, difficulty and the reject code.
  - **Rule checks:** one button each, showing the code. The row must wrap on a phone.
  - **Accessibility:** update the live region only when the step changes or the setup ends.
  - **Limits:** one short line per step (15 words or fewer); keyboard and reduced motion work; no sideways scroll at
    375 px; playground JS stays under **100 kB gzip**.
- **README:** row 10 ("Difficulty and time: retargeting, timestamp rules, time-warp attack" — proof: "Core's
  retarget formula and compact rounding, two real mainnet retargets, full difficulty story test"); Status and
  "Play with it"; the limits below. Remove "No difficulty retargeting or timestamp validity rules" from the limits.

## Not in scope (do not build; list it in the README)
- Testnet's 20-minute minimum-difficulty exception, and BIP 94's base-bits change that goes with it.
- `PermittedDifficultyTransition` and headers presync.
- Proposed mainnet fixes for the time warp; mainnet has none today.
- Network-adjusted time: Core now uses only the node's own clock, as here.
- Payments, fees and miner economics in this story.
- Everything still listed under milestones 8 and 9's limits.

## Rules
- Do not edit the fixtures. Change existing code **only** as listed in "Small changes to existing code".
- Files under 400 lines; functions under 50 lines; no `console` in `src/`; no `any`; immutable data.
- New files obey the 110-character limit and are added to `test/style.test.ts`.
- New `src/` code imports hashing only from `src/hash.ts`, so the browser build keeps working.
- Coverage stays at 80% or more **per file**.
- In your report, link files with relative paths only (for example `docs/difficulty-results.json`), never a full
  path on this computer.

## When you finish
Run `npm run typecheck`, `npm test`, `npm run coverage` and `npm run playground:build`. Report:
- the files you added or changed;
- the test count, results and coverage;
- the JS bundle size;
- how long `runDifficulty()`, `runUpgrade()` and `runJourney()` take in Node;
- the real numbers:
  - for each period 0–8: hashrate, bits, difficulty, average minutes by the real clock and by header times;
  - each retarget factor, and confirmation that 64 was clamped;
  - the hashes of blocks 16, 32, 64, 112 and 144;
  - N2's tip and its reject code at 112; N1's final bits and difficulty;
  - the gap between header time and real clock at block 144;
- confirmation that milestones 8 and 9's numbers are unchanged;
- anything you were unsure about.

You cannot see the page, so say so. Do not claim something passed unless you ran it.
