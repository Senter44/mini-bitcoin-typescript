# Milestone 9 brief for Codex: upgrading the rules (a soft fork, then a hard fork)

You are Codex, building milestone 9. Afterwards Claude will read every file, run the tests, mutation-test them, and try
the page in a real browser. Before you start, read:
- `README.md`, `docs/simulation-brief.md` and `docs/simulation-review.md` (milestone 8 and its follow-ups);
- everything in `src/sim/`, plus `src/verify-input.ts`, `src/block.ts`, `src/transaction.ts`, `src/address.ts`;
- `playground/ui/journey.ts`, `scripts/journey.ts` and `test/sim-browser.test.ts` (copy their patterns).

Work only inside this folder. There is no network access; do not install packages. Do not run git: save your files in
the folder and Claude will commit them.

## Goal
Milestone 8 showed how nodes agree **today**. This milestone shows how they agree to **change the rules**, using the
2016–2017 SegWit upgrade and the Bitcoin Cash split as the model:

1. **Miners vote** with a bit in the block version (BIP 9). Nodes count the votes in fixed windows of blocks.
2. The rule **locks in**, waits one window, then turns **active**.
3. **Old nodes** keep working: they get blocks without the witness bytes, and see SegWit coins as "anyone can spend".
4. **Soft fork:** after activation, an old miner steals a SegWit coin without a signature. Old nodes accept that block,
   new nodes reject it. The majority's chain grows longer and **every node, old ones too, ends up on it**. The theft
   disappears.
5. **Hard fork:** one node switches to bigger blocks. Everyone else rejects its first big block, and that node
   rejects their chain. **The split never heals**: two chains, and Bob's coin exists on both.

Everything is in memory and deterministic, as in milestone 8. Messages between nodes are raw bytes.

## Already checked by Claude (sources and numbers)
- **Bitcoin Core's current `versionbits.cpp`:**
  - A block's state is the state of the first block of its period. It is computed from the previous period's last
    block (`pindexPrev`), using that block's median time past (MTP).
  - The genesis period is `DEFINED`.
  - `DEFINED → STARTED` when MTP ≥ start time.
  - In `STARTED`, **lock-in is checked before timeout**: count ≥ threshold → `LOCKED_IN`; otherwise MTP ≥ timeout →
    `FAILED`. BIP 9's original text checks the timeout first. **Follow Core**, and say so in a comment.
  - `LOCKED_IN → ACTIVE` when `pindexPrev.height + 1 ≥ min_activation_height`.
  - `ACTIVE` and `FAILED` never change.
  - Start time `-1` means always active and `-2` means never active.
- **Signalling:** a block signals when `(version & 0xE0000000) == 0x20000000` and its bit is set. Miners set the bit in
  `STARTED` and `LOCKED_IN` only.
- **MTP (Core's `chain.h`):** take the times of this block and up to 10 ancestors (11 in all, fewer near genesis).
  Sort them and return `sorted[floor(n / 2)]`.
- **Regtest** uses period 144 and threshold 108 (75%). Mainnet SegWit used 1916 of 2016 (95%), bit 1; Taproot used
  1815 (90%).
- **Bitcoin Core 0.13.1 (the first SegWit release):**
  - script flags got `SCRIPT_VERIFY_WITNESS` only once SegWit was active;
  - a block with witness data before activation was rejected with `unexpected-witness`;
  - the mempool rejected witness transactions before activation with `no-witness-yet`;
  - `bad-blk-length` rejects a block whose size without witness is over 1,000,000 bytes;
  - peers without witness support were sent transactions **without** witness bytes.
- **Old nodes (0.12):** `OP_0 <20 bytes>` matches no standard template, so a payment spending it fails
  `AreInputsStandard` → `bad-txns-nonstandard-inputs`. BIP 141: old nodes "consider all witness programs as
  anyone-can-spend scripts".
- **Bitcoin Cash (UAHF spec):**
  - activation when MTP ≥ 1501590000 (1 Aug 2017);
  - "a block size larger than 1,000,000 bytes for the fork block";
  - an 8,000,000-byte limit;
  - replay protection with SIGHASH_FORKID (not in scope here).
- **Today's Core** buries SegWit (mainnet height 481,824; regtest height 0) and always verifies witnesses. This
  milestone **replays the 2016–2017 software on purpose**.
- **My own calculator** (independent of this repo) gives these results:
  - for the scenario below: STARTED at block 16, signal counts 8, 11 and 12 of 16, LOCKED_IN at 64, ACTIVE at 80;
  - SegWit's real heights: 2016 × 238 = 479,808 (lock-in) and 2016 × 239 = 481,824 (active);
  - Taproot: LOCKED_IN from 687,456 (2016 × 341), staying LOCKED_IN until its min activation height
    709,632 (2016 × 352);
  - MTP with this repo's times (genesis G, 600 s apart) at heights 0, 1, 2, 5, 10, 15:
    G, G+600, G+600, G+1800, G+3000, G+6000.
- **Speed:** checking blocks slows down as the chain grows, because `changeTip` hashes **every transaction in the whole
  chain** for its `confirmed` set.
  - Building that set from the **added** blocks only cut 432 blocks on 3 nodes from 7.4 s to 1.6 s.
  - All 95 simulation tests still passed. I measured this and then undid it; the change is yours to make (below).

## Settings
New constants in `src/sim/params.ts` (names may differ, values may not):

| Name | Value |
|---|---|
| `SIM_PARAMS` (milestone 8) | unchanged, plus `ruleset: 'segwit'`, `segwit: { bit: 1, startTime: ALWAYS_ACTIVE, timeout: NO_TIMEOUT, period: 144, threshold: 108, minActivationHeight: 0 }`, `forkHeight: null` |
| `UPGRADE_PARAMS` | `SIM_PARAMS` with `segwit: { bit: 1, startTime: G + 6000, timeout: G + 86400, period: 16, threshold: 12, minActivationHeight: 0 }` where G = `genesisTime` |
| `LEGACY_PARAMS` | `UPGRADE_PARAMS` with `ruleset: 'legacy'` (the node does not know SegWit at all) |
| `BIG_BLOCK_PARAMS` | `UPGRADE_PARAMS` with `maxBlockWeight: 8000000`, `forkHeight: 104` |
| `ALWAYS_ACTIVE`, `NEVER_ACTIVE`, `NO_TIMEOUT` | `-1`, `-2`, `Number.MAX_SAFE_INTEGER` |

The period is 16, not regtest's 144, so the story fits in about 110 blocks. The 75% ratio is regtest's (12/16 =
108/144). Say this in the README and in a comment.

## What to build
- `src/sim/versionbits.ts` (pure functions, no nodes):
  - `medianTimePast(times)`, where `times` is the newest last;
  - `signals(version, bit)`;
  - `nextState(previous, { count, previousMtp, nextHeight }, deployment)`;
  - `blockVersion(state, bit, wantsToSignal)`.
- **Deployment state per block:** each `StoredBlock` stores its own SegWit state.
  - Genesis is `DEFINED`, or `ACTIVE` when the start time is `ALWAYS_ACTIVE`.
  - A block whose height is not a multiple of the period copies its parent's state.
  - A block at a multiple of the period computes `nextState` from the parent's state. The count covers the
    parent's whole period (only when that state is `STARTED`), and the MTP is the parent's.
  - Walk the block's **own ancestors**, not the active chain.
  - Export `segwitStateForChild(node, parentHash)`; it returns `null` for a legacy node. The node checks, the mempool
    and the miner all use it.
- **Rulesets** (see "Rules the nodes enforce"): `'segwit'` (new software) and `'legacy'` (old software).
- **Relay:** `relayBytes(target, kind, raw)`, or similar. It gives a legacy node the bytes **without witness**,
  like Core 0.13.1 did for peers without witness support. Add `serializeBlockWithoutWitness`.
- **Node upgrade:** `upgradeNode(node, params)` returns the same node with new params (a restart with new software).
- `src/sim/upgrade.ts` (generator `upgradeSteps()` and `runUpgrade()`), plus `upgrade-data.ts` and
  `upgrade-cheats.ts`. Copy the journey's split.
- `scripts/upgrade.ts`, `playground/ui/upgrade.ts`, and `docs/upgrade-results.json` (your measured numbers).
- Keep each file under 400 lines. If `chain.ts` grows too big, move the block checks to `src/sim/block-rules.ts`.

## Small changes to existing code
1. `src/sim/chain.ts`:
   - `StoredBlock` gains `txids` (computed once, when the block connects) and `segwit` (its state).
   - `changeTip` builds `confirmed` from the **added** blocks' stored txids only.
   - `confirmations()` uses the stored txids.
   - The block checks become ruleset- and state-aware (next section).
2. `src/sim/params.ts`: the new fields and constants above.
3. `src/verify-input.ts`: `verifySpend(tx, index, prevout, options = { witness: true })`. With `witness: false`, a
   witness-program output is anyone-can-spend, as old nodes saw it:
   - **native:** valid when the scriptSig is empty;
   - **P2SH-wrapped:** valid when the scriptSig is exactly one canonical push of a redeemScript whose hash160
     matches, and the redeemScript is a witness program;
   - the witness is not looked at.
   Every other template behaves exactly as now.
4. `src/sim/validate.ts`: `checkSpends` and `checkBlockTransactions` take `witnessActive` and pass it to `verifySpend`.
5. `src/sim/mempool.ts`: `checkRelay` and `rebuildMempool` take the ruleset and whether SegWit is active for the next
   block (codes below).
6. `src/sim/coinbase.ts`:
   - `witnessCommitment` becomes optional: without it there is no commitment output and no reserved-value witness;
   - allow extra outputs after the payout.
7. `src/sim/miner.ts`:
   - `BlockTemplate` gains `version` and `witness`;
   - `assembleBlock` uses them, with defaults that give **byte-identical** milestone 8 blocks;
   - `buildBlockTemplate` takes `signal?: boolean` and `extraOutputs?`, and sets `version` and `witness` from
     `segwitStateForChild`;
   - a legacy node's template never signals and never has a commitment.
8. `src/sim/genesis.ts`: no witness data when the deployment is not `ALWAYS_ACTIVE`.
9. `src/index.ts` exports, `scripts/play.ts` (an `upgrade` command, `HELP`, `tour`), `playground/main.ts`,
   `test/style.test.ts` (add the new files).

**Milestone 8 must not change.** `runJourney()` must give the same hashes, nonces, fees and results as
`docs/simulation-results.json`, and every existing test must pass unchanged.

## Rules the nodes enforce
**Header checks, in Core's order.** Bits, proof of work and the merkle root as now. Then **`bad-blk-length`** when the
size without witness × 4 > `maxBlockWeight` (so 1,000,000 bytes for `UPGRADE_PARAMS` and `LEGACY_PARAMS`, and
2,000,000 for `BIG_BLOCK_PARAMS`). Then the coinbase checks, and then:

| Ruleset and state | Witness checks | Scripts | Weight |
|---|---|---|---|
| `segwit`, state `ACTIVE` | as milestone 8 (commitment, `bad-witness-*`) | `witness: true` | `bad-blk-weight` as now |
| `segwit`, not `ACTIVE` | **any** witness data in the block, including the coinbase's reserved value → `unexpected-witness` | `witness: false` | as now |
| `legacy` | not checked; a block or transaction **with** witness data cannot be read → `decode-failed` | `witness: false` | `bad-blk-length` only |

- **Fork rule** (checked right after `bad-blk-length`): with `forkHeight` set, the block at exactly that height must be
  over 1,000,000 bytes without witness, or the node rejects it with `fork-block-too-small`. This is this
  simulation's own code, modelled on the UAHF rule.
- **Mempool, `segwit` ruleset:** a transaction with witness data, while SegWit is not active for the next block →
  `no-witness-yet`. This is checked right after the coinbase check, **before** inputs are looked up.
- **Mempool, `legacy` ruleset:** a transaction with an input whose coin's script is a witness program →
  `bad-txns-nonstandard-inputs`. This is checked after the coin lookup and before scripts. Rebuilding the mempool
  after a reorg uses the same rule.

### Reject codes added in this milestone
| Code | When | Source |
|---|---|---|
| `unexpected-witness` | new node, SegWit not active, block has witness data | Core 0.13.1 |
| `no-witness-yet` | new node's mempool, witness transaction before activation | Core 0.13.1 |
| `bad-txns-nonstandard-inputs` | old node's mempool, input spends a witness program | Core 0.12/0.13.1 |
| `bad-blk-length` | size without witness × 4 > max weight | Core `CheckBlock` |
| `fork-block-too-small` | big-block node, fork-height block ≤ 1,000,000 bytes | this simulation (UAHF REQ-3) |

## The scenario (`runUpgrade`)
People: `miner one` (P2WPKH, new software, N1), `miner two` (**P2PKH**, old software, N3), `miner big` (P2WPKH, N2
after its upgrade), `bob` (P2WPKH, the same address as milestone 8). Use `keyFromWords` and regtest addresses.

**Nodes:** N1 `UPGRADE_PARAMS`, N2 `UPGRADE_PARAMS`, N3 `LEGACY_PARAMS`, all with the same genesis
(`makeGenesis(UPGRADE_PARAMS)`, no witness data). Every block and transaction goes to all three nodes through
`relayBytes`.

**Who mines, blocks 1–101:** block h is mined by miner one when `h % 16 < k`, otherwise by miner two, where
k = 8, 8, 11, 12, 12, 12, 12 for period p = `floor(h / 16)` = 0…6. Block 0 is genesis. From block 102 the table says
who mines. Miner one signals when its template's state allows it.
Miner two never signals (version `0x20000000`).

| Step | Blocks | What happens | Expected |
|---|---|---|---|
| `start` | 0 | three nodes share genesis | N1, N2 new; N3 old |
| `defined` | 1–15 | the window is not open yet | `DEFINED`, 0 of 16 signal |
| `started` | 16–31 | MTP(15) = G+6000 = start time, so voting opens | `STARTED`, 8 of 16 |
| `short` | 32–47 | one block short | `STARTED`, 11 of 16 |
| `locked` | 48–63 | 75% reached | 12 of 16, `LOCKED_IN` from 64 |
| `grace` | 64–79 | miners keep signalling, with no effect | `LOCKED_IN`, 12 of 16 |
| `active` | 80 | the new rules apply from block 80 | N1, N2 `ACTIVE`; N3 knows nothing; all at the same tip |
| `mature` | 81–100 | coins mature | |
| `pay` | 101 | at tip 100, miner one pays Bob 1,000,000 sat at 2 sat/vB (fee 282, change 4,998,999,718) | relay: N1 ✓, N2 ✓, N3 ✗ `bad-txns-nonstandard-inputs`. Block 101 (miner one) is accepted by all. N3's copy has no witness: same txid, 113 bytes instead of about 222 |
| `theft` | 102 | miner two (from N3's template) adds a payment spending Bob's coin with an empty scriptSig and **no witness**, all 1,000,000 sat to miner two (fee 0) | N3 ✓ (Bob 0 on N3); N1, N2 ✗ `script-verify-failed` |
| `heal` | 102′, 103′ | miner one mines two blocks on N1's tip | N3: 102′ ties (first seen stays), 103′ reorgs: 1 dropped, 2 added, **0 returned**. Bob 1,000,000 on all nodes |
| `hardfork` | 104 | `upgradeNode(N2, BIG_BLOCK_PARAMS)`; miner big mines 104 with an extra coinbase output: `0x6a` + 1,000,000 zero bytes | N2 ✓; N1 ✗ and N3 ✗ `bad-blk-length` |
| `split` | 104′, 105′, then 105 | miner one mines 104′ and 105′; then miner big mines 105 on N2 | N2 ✗ `fork-block-too-small`, then ✗ `prev-blk-not-found`; N1 and N3 ✗ `prev-blk-not-found` for 105. N1 and N3 at
105′, N2 at 105. Bob has 1,000,000 on both chains |
| `cheats` | — | five cheats, below | each code as listed |

**Cheats (do not change the nodes; keep the node snapshots you need, they are immutable):**

| Cheat | Sent to | Code |
|---|---|---|
| A SegWit block before activation (N1's template at tip 60, forced to include the commitment) | N1 as it was at 60 | `unexpected-witness` |
| A SegWit payment before activation (Bob's payment bytes from block 101) | N1 as it was at 60 | `no-witness-yet` |
| Steal Bob's coin through a new node (the theft payment) | final N1 | `script-verify-failed` |
| Steal Bob's coin through an old node | final N3 | `bad-txns-nonstandard-inputs` |
| Send witness bytes to an old node (block 101 with witness) | final N3 | `decode-failed` |

## The traps (get these right, and say in comments where they matter)
1. `≥`, not `>`: start time, timeout, threshold, and the minimum activation height.
2. The state changes only at the first block of a period, using the **previous** period's last block.
3. Count signals only when the previous state is `STARTED`. Signals during `LOCKED_IN` change nothing.
4. In `STARTED`, lock-in beats the timeout in the same period (Core), unlike BIP 9's text.
5. Header `version` is parsed as a **signed** int32 (`| 0` in `parseHeader`). `signals()` must give the right answer
   for `0x20000002`, `0x60000002` (top bits 011 → no), `0xE0000002`, `4`, and their signed forms.
6. MTP near genesis uses fewer than 11 times; the median index is `floor(n / 2)` of the sorted list.
7. Before activation, even the coinbase's 32-byte reserved value is witness data → `unexpected-witness`.
8. An old node gets bytes without witness. The txid, merkle root and block hash are identical; only the wtxid
   differs.
9. The state comes from the block's own branch. Two forks can be in different states.
10. The theft must be mined directly, because no mempool accepts it. After the reorg, N3 must not put it back
    (`bad-txns-nonstandard-inputs`).
11. `bad-blk-length` comes before the coinbase and witness checks, as in Core's `CheckBlock`.
12. The 1,000,001-byte script needs a 5-byte CompactSize (`0xfe` + 4 bytes). The template's weight must include it.
13. Without `fork-block-too-small`, N2 would accept 104′ and 105′ and reorg back: a hard fork must cut itself off.
14. `ALWAYS_ACTIVE` keeps milestone 8 byte-for-byte the same, genesis included.

## Tests (write first, watch them fail, then implement)
1. `signals`: the five versions in trap 5, both signed and unsigned.
2. `medianTimePast`: Claude's six values above, and an unsorted list.
3. `nextState`, every branch:
   - start time equality;
   - threshold − 1 and threshold;
   - timeout with and without lock-in in the same period;
   - `ALWAYS_ACTIVE` and `NEVER_ACTIVE`;
   - `FAILED` and `ACTIVE` stay.
4. Real numbers:
   - SegWit: 1916 of 2016, `LOCKED_IN` at 479,808, `ACTIVE` at 481,824;
   - Taproot: 1815 of 2016 with min height 709,632. `LOCKED_IN` at 687,456 stays `LOCKED_IN` at 689,472 and 707,616,
     then becomes `ACTIVE` at 709,632.
5. Per-block state on a small chain: boundaries at 16, 32, …, and a fork whose branches differ.
6. `verifySpend` with `witness: false`:
   - native P2WPKH with an empty scriptSig → ok;
   - a non-empty scriptSig → rejected;
   - P2SH-wrapped → ok;
   - P2PKH and multisig unchanged.
7. New node before and after activation, using test params with maturity 1:
   - a P2WPKH spend with no witness is valid before activation and `script-verify-failed` after;
   - a block with only a coinbase reserved value → `unexpected-witness` before activation.
8. Legacy node:
   - accepts a stripped SegWit block;
   - `decode-failed` for witness bytes;
   - `bad-txns-nonstandard-inputs`.
9. `bad-blk-length` boundary, on a block with **no** witness data (a legacy node, or before activation; with a
   witness the weight check would fail first): exactly 1,000,000 bytes without witness is accepted, 1,000,001 is
   rejected. Grow the coinbase's extra output to hit it.
10. Fork rule: `fork-block-too-small`, and a 1,000,001-byte fork block accepted by a big-block node.
11. Mempool: `no-witness-yet` comes before a missing input.
12. The scenario: every row of the table, the per-period counts, the balances, the reorg and split results, and
    every cheat.
13. Milestone 8 regression: `runJourney()` equals `docs/simulation-results.json`, for hashes, nonces, fees and results.
14. Speed: `runUpgrade()` finishes in under 5 s in Node. `upgradeSteps()` yields once per block during mining, as the
    journey does. Also a browser-hash run, like `test/sim-browser.test.ts`.

## Show it off
- **CLI:** `npm run play -- upgrade` prints each step in a few lines:
  - each period's state and its signal count, like `12/16`;
  - each node's ✓/✗ and its code;
  - block hashes with their leading zeros marked;
  - the sizes with and without witness;
  - the final two tips with a short hash, so the split shows.
  Print no internal flags, and write "1 confirmation", not "1 confirmations".
- **New playground experiment "08 · Upgrade the rules":**
  - **Start** runs the setup with progress. Pull steps between animation frames, as the journey does.
  - **Vote chart:** 7 rows (periods 0–6) of 16 cells.
    - A cell is a block; filled means it signals. Mark who mined it with text, not just colour.
    - Each row ends with `count/16` and the state.
    - Draw a line at 12.
  - **Nodes:** three chips with ✓/✗, tip height, "new rules" or "old rules", and the SegWit state (`—` for N3).
  - **Chains:** for `heal` and `split`, a strip of each node's last six blocks with short hashes.
  - **Bytes:** in `pay`, the same txid, with the size seen by N1 and by N3.
  - **Cheats:** one button each, showing the target node and the code. The button row must wrap on a phone.
  - **Accessibility:** update the live region **only** when a step changes or the setup ends, never on every frame
    (follow-up 2 of the milestone 8 review).
  - **Limits:**
    - one short line per step, 15 words or fewer;
    - it works with the keyboard and with reduced motion;
    - no sideways scroll at 375 px;
    - playground JS stays under **100 kB gzip**.
- **README:**
  - row 9 in the milestones table ("Soft and hard forks: BIP 9 voting, old vs new nodes, chain split" — proof:
    "Core's version-bits rules, SegWit and Taproot activation heights, full upgrade test");
  - Status and "Play with it";
  - the limits below.

## Not in scope (do not build; list it in the README)
- BIP 148 (UASF) and BIP 91. The scenario shows only miner voting.
- Warnings that old nodes show for unknown version bits.
- Taproot itself. Its numbers are only tested in `nextState`.
- Replay protection (SIGHASH_FORKID), and other Bitcoin Cash rules beyond the fork-block size and the 8 MB limit.
- Buried deployments: today Core enforces SegWit from a fixed height instead of counting votes. Mention it in one
  README line.
- Everything still listed under milestone 8's limits.

## Rules
- Do not edit the fixtures. Change existing code **only** as listed in "Small changes to existing code".
- Files under 400 lines; functions under 50 lines; no `console` in `src/`; no `any`; immutable data.
- New files obey the 110-character limit and are added to `test/style.test.ts`.
- New `src/` code imports hashing only from `src/hash.ts`, so the browser build keeps working.
- Coverage stays at 80% or more **per file**.

## When you finish
Run `npm run typecheck`, `npm test`, `npm run coverage` and `npm run playground:build`. Report:
- the files you added or changed;
- the test count, results and coverage;
- the JS bundle size;
- how long `runUpgrade()` and `runJourney()` take in Node (before and after the `confirmed` fix, if you measured it);
- the real numbers:
  - each period's signal count and state;
  - the activation height;
  - block 101's payment: txid, wtxid, size with and without witness;
  - the hashes of 102 (theft), 102′, 103′, 104 (big), 104′, 105′ and 105;
  - block 104's size without witness and its weight;
  - the final tips of N1, N2 and N3;
- confirmation that milestone 8's numbers are unchanged;
- anything you were unsure about.

You cannot see the page, so say so. Do not claim something passed unless you ran it.
