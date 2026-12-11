# Milestone 12 brief for Codex: fee bumps (RBF) and time locks (nLockTime, BIP 68, CLTV, CSV)

You are Codex, building milestone 12. Afterwards Claude will read every file, run the tests, mutation-test them, and
try the page in a real browser. Before you start, read:
- `README.md`, `docs/taproot-brief.md` and `docs/taproot-review.md` (milestone 11 and its follow-ups);
- `src/transaction.ts`, `src/sighash.ts`, `src/verify-input.ts`, `src/verify-taproot.ts`, `src/taproot.ts`,
  `src/schnorr.ts`, `src/script.ts`;
- everything in `src/sim/`, especially `mempool.ts`, `chain.ts`, `validate.ts`, `clock.ts`, `miner.ts`,
  `wallet.ts` and the `taproot-*.ts` files;
- `playground/ui/taproot.ts`, `scripts/taproot.ts`, `test/sim-taproot*.test.ts`, `test/taproot-*.test.ts`,
  `test/sim-network.test.ts`, `test/sim-helpers.ts` and `test/helpers.ts` (copy their patterns);
- `test/fixtures/timelocks.json` (new, written by Claude; do not edit it).

Work only inside this folder. There is no network access; do not install packages. Do not run git: save your files in
the folder and Claude will commit them. **Your final message is your report.** Claude saves it as
`docs/timelock-codex-report.md`, so do not write that file yourself.

## Goal
Two everyday problems, and Bitcoin's tools for them:

1. **A stuck payment.** Alice pays too little fee, and miners pick better-paying payments first. Today's Bitcoin Core
   lets her **replace** the waiting payment with one that pays more (replace-by-fee, RBF).
2. **Waiting on purpose.** A payment or a coin can say "not before …":
   - `nLockTime` (the whole payment): "not before block 107" or "not before this date". Like a post-dated cheque.
   - `nSequence` (BIP 68, one input): "not until this coin is 6 blocks old".
   - `OP_CHECKLOCKTIMEVERIFY` (CLTV, BIP 65) and `OP_CHECKSEQUENCEVERIFY` (CSV, BIP 112) put those locks **inside
     the coin's script**, so they bind whoever spends it.

The story: Alice's stuck payment and its bump; a post-dated cheque; a date lock; and a Taproot "savings vault" where
Alice can spend at any time, a backup key 6 blocks after the coin confirms, and her heir after block 125.

Everything is in memory and deterministic, as in milestones 8–11.

## Already checked by Claude (sources and numbers)
Read on 2026-12-11 from Bitcoin Core master (latest release v32.1): `src/consensus/tx_verify.cpp` (`IsFinalTx`,
`CalculateSequenceLocks`, `EvaluateSequenceLocks`), `src/validation.cpp` (`CheckFinalTxAtTip`,
`CalculateLockPointsAtTip`, `CheckSequenceLocksAtTip`, `PreChecks`, `ReplacementChecks`, `ContextualCheckBlock`,
`ConnectBlock`), `src/script/interpreter.cpp` (`OP_CHECKLOCKTIMEVERIFY`, `OP_CHECKSEQUENCEVERIFY`, `CheckLockTime`,
`CheckSequence`), `src/script/script_error.cpp`, `src/primitives/transaction.h`, `src/script/script.h`,
`src/policy/rbf.cpp`, `src/policy/rbf.h`, `src/policy/policy.h`, `src/util/feefrac.cpp` (`CompareChunks`),
`src/kernel/chainparams.cpp`, `doc/policy/mempool-replacements.md`, and `src/test/data/tx_valid.json` /
`tx_invalid.json`.

**Finality** (`IsFinalTx`, consensus). `THRESHOLD = 500,000,000`:
```text
final if locktime == 0
final if locktime < (locktime < THRESHOLD ? height : cutoff)
otherwise final only if EVERY input's sequence == 0xffffffff
```
- In a block: `height` = the block's height, `cutoff` = the median time past (MTP) of its **parent** (BIP 113).
  Reject code `bad-txns-nonfinal`. This applies to every transaction, the coinbase included.
- In the mempool: `height` = tip height + 1, `cutoff` = MTP of the tip. Reject code `non-final`.

**Relative locks** (BIP 68: `CalculateSequenceLocks`, `EvaluateSequenceLocks`, consensus):
```text
minHeight = -1; minTime = -1
if tx.version (unsigned) < 2: no relative locks
for each input whose sequence does NOT have bit 31 (0x80000000):
  if bit 22 (0x00400000) is set:   // time, in units of 512 seconds
    minTime = max(minTime, MTP(ancestor at max(coinHeight - 1, 0)) + (sequence & 0xffff) * 512 - 1)
  else:                            // blocks
    minHeight = max(minHeight, coinHeight + (sequence & 0xffff) - 1)
passes if minHeight < height AND minTime < parentMtp
```
- In a block: `height` = the block's height, `parentMtp` = MTP of its parent. Reject code `bad-txns-nonfinal`.
  Core skips the coinbase.
- In the mempool: `height` = tip + 1, `parentMtp` = MTP of the tip. Reject code `non-BIP68-final`.

**CLTV** (`CheckLockTime`). `n` is the script number (up to 5 bytes):
- `n < 0` → `Negative locktime`.
- `Locktime requirement not satisfied` if `n` and `tx.locktime` are on different sides of 500,000,000, or
  `n > tx.locktime`, or **this input's** sequence is `0xffffffff`.
- The opcode leaves `n` on the stack, which is why scripts follow it with `OP_DROP`.

**CSV** (`CheckSequence`):
- `n < 0` → `Negative locktime`. This is checked first: −2 has bit 31 set in two's complement but still fails.
- `n` has bit 31 → the opcode does nothing (NOP) and passes.
- `Locktime requirement not satisfied` if `tx.version < 2` (unsigned), or this input's sequence has bit 31, or
  after masking both with `0x0040ffff` they are of different types (bit 22), or masked `n` > masked sequence.

**Replace-by-fee** (Core v31+, `ReplacementChecks` and `policy/rbf.cpp`; Core v28 made it the default):
- Any pending payment may be replaced. Signalling (BIP 125's old rule 1) and the "no new unconfirmed inputs" rule
  (old rule 2) were removed.
- Before looking for conflicts: same wtxid already pending → `txn-already-in-mempool`; same txid with a different
  witness → `txn-same-nonwitness-data-in-mempool`.
- Rule 5: more than 100 distinct conflicting clusters → `too many potential replacements`.
- Rule 3: the replacement's fee is less than the sum of the fees it replaces → `insufficient fee`.
- Rule 4: (replacement fee − replaced fees) < incremental relay rate × the replacement's vsize → `insufficient fee`.
- Rule 6: the mempool's fee-rate diagram must **strictly** improve → `replacement-failed`
  (`insufficient feerate: does not improve feerate diagram`). The diagram's sizes are **weight units**.
- Core v30+ uses 0.1 sat/vB for both the minimum relay fee and the incremental relay fee. This model has used a
  1 sat/vB minimum since milestone 8, so use **1 sat/vB** for the incremental rate too, and say so in the README.

**The diagram check here.** This model has no unconfirmed chains, so every pending payment is its own cluster. The
old diagram is the replaced payments, each one chunk `(fee, weight)`, sorted by fee per weight, highest first. The
new diagram is the replacement alone. Port Core's `CompareChunks(new, old)` and accept only `better`:
```text
compare(c0, c1):   // lists of chunks {fee, size}, best first. Points are running totals.
  next = [0, 0]; total = [(0, 0), (0, 0)]; better = [false, false]
  loop:
    done0 = next[0] == len(c0); done1 = next[1] == len(c1); if done0 and done1: stop
    u = done0 ? 1 : done1 ? 0 : (nextPoint(0).size > nextPoint(1).size ? 1 : 0)
    P = nextPoint(u); A = total[other]; AP = P - A
    if done0 or done1: cmp = sign(AP.fee * 1 - 0 * AP.size)        // the finished side continues flat
    else: B = nextPoint(other); AB = B - A; cmp = sign(AP.fee * AB.size - AB.fee * AP.size)
          if B.size == P.size: advance(other)
    if cmp > 0: better[u] = true;  if cmp < 0: better[other] = true
    advance(u)
    if better[0] and better[1]: return 'unordered'
  return better[0] and not better[1] ? 'better' : better[1] and not better[0] ? 'worse' : 'equal'
```
`nextPoint(d)` = `total[d]` + the next chunk of side `d`; `advance(d)` adds that chunk to `total[d]`. Use BigInt
cross-multiplication only, never division or floats.

**Soft-fork heights** (`chainparams.cpp`, mainnet): CLTV active from block 388,381, CSV (BIP 68, 112, 113) from
419,328. This model treats all of them as always active, as Core now does ("buried").

**Test data in `test/fixtures/timelocks.json`:**
- `coreVectors`: 59 rows from Core's `tx_valid.json` / `tx_invalid.json` whose spent script is `<number> CLTV [1]`
  or `<number> CSV [1]`. CLTV: 8 pass, 2 `Negative locktime`, 12 `Locktime requirement not satisfied`. CSV: 24 pass
  (15 of them because the operand disables the opcode), 3 `Negative locktime`, 10 unsatisfied. Claude checked
  every row with a separate implementation; all agree with Core's labels.
- `mainnet`: the 11 transactions with a nonzero `nLockTime` in the real blocks 482,683 and 620,394 (already in
  `test/fixtures/segwit.json`). 7 locks are **enforced** (some input sequence is `0xfffffffe` or `0xfffffffd`); their
  lock time is 1–98 blocks before the block, which is how Core's wallet discourages "fee sniping". 4 locks are
  **ignored** because every sequence is `0xffffffff`; one of them is block 620,394's coinbase, whose lock time is
  a date in 2077 (2077-08-08T11:07:07Z).

**Story numbers.** Claude computed these with today's wallet and miner code and its own rule checker. Your code must
give the same numbers; if one differs, find out why and say so in your report.

## Settings
No new `ChainParams` field. Finality, BIP 68, CLTV and CSV are always active. The story uses `SIM_PARAMS` (fixed
difficulty, regtest addresses). The incremental relay rate is 1 sat/vB. The block weight cap in the "stuck" steps
is **3,000 WU**, passed as `maxWeight` to `buildBlockTemplate`.

## What to build
- `src/timelock.ts`: constants `LOCKTIME_THRESHOLD`, `SEQUENCE_FINAL`, `SEQUENCE_DISABLE_FLAG`, `SEQUENCE_TYPE_FLAG`,
  `SEQUENCE_MASK`, `SEQUENCE_GRANULARITY`; `isFinalTx(tx, height, cutoff)`;
  `sequenceLocks(tx, coinHeights, mtpAt)` → `{ minHeight, minTime }`; `sequenceLocksPass(locks, height, parentMtp)`;
  `scriptNumberPush(value: bigint)` (the minimal push: `OP_0`, `OP_1NEGATE`, `OP_1`…`OP_16`, or the shortest
  little-endian sign-magnitude bytes); `decodeScriptNumber(bytes, maxSize = 5)` (throws `RangeError` when longer);
  `checkLockTimeVerify(n: bigint, tx, index)` and `checkSequenceVerify(n: bigint, tx, index)`, which throw `Error`
  with Core's texts.
- `src/sim/replacement.ts`: `INCREMENTAL_RELAY_RATE = 1n`, `MAX_REPLACEMENT_CANDIDATES = 100`, type `Chunk`,
  `compareDiagrams(next, old)` (the port above), and `checkReplacement(candidate, conflicts)` returning a `Check`.
- `src/sim/clock.ts`: `lockContext(node, parentHash)` → `{ height, parentMtp, mtpAt(height) }`. `height` is the
  child's height, and `mtpAt(h)` is the MTP of the ancestor at height `h` on that parent's own branch.
- Tapscript timelock leaves: `<n> OP_CHECKLOCKTIMEVERIFY (0xb1) OP_DROP (0x75) <32-byte key> OP_CHECKSIG` and the
  same with `OP_CHECKSEQUENCEVERIFY (0xb2)`. Add `tapscriptTimelock('after-height' | 'after-blocks', n, key)` in
  `src/sim/taproot-wallet.ts`, and accept the two shapes in `src/verify-taproot.ts` (see the small changes).
- The story: `src/sim/timelock-story.ts` (`timelockSteps()` generator and `runTimelocks()`),
  `src/sim/timelock-data.ts` (people, vault plan, views) and `src/sim/timelock-tries.ts` (the failed tries).
- `scripts/timelocks.ts`, `playground/ui/timelocks.ts` and `playground/ui/timelocks.css`.
- Tests `test/timelock-*.test.ts` (library) and `test/sim-timelock*.test.ts` (story); results in
  `docs/timelock-results.json`.

## Small changes to existing code
1. `src/sim/mempool.ts`: `checkRelay` gains an options object `{ replace?: boolean; lock?: LockContext }`. Order:
   `checkTransaction` → coinbase → `no-witness-yet` → **`non-final`** → **`txn-already-in-mempool`** /
   **`txn-same-nonwitness-data-in-mempool`** → conflicts (`replace` false: `txn-mempool-conflict` as today;
   true: remember them) → `unconfirmed-input` → legacy policy → **`non-BIP68-final`** (only when every input coin
   exists; otherwise leave the missing coin to `checkSpends`) → `checkSpends` → min relay fee → dust →
   **replacement rules** (if there were conflicts). On success also return the replaced txids.
   `rebuildMempool` takes the lock context and **never replaces**: after a reorg, a returned payment that conflicts
   with a pending one is dropped, as today. Payments that are no longer final under the new tip leave the mempool.
2. `src/sim/chain.ts`: `acceptTransaction` uses `replace: true`, removes every replaced entry and adds the new one.
   Its result stays exactly `{ ok: true }`. `connect` and `changeTip` pass lock contexts.
3. `src/sim/validate.ts`: `checkBlockTransactions(…, lock?)`. After the `checkTransaction` loop and before
   `bad-cb-height`, check `isFinalTx` for every transaction (cutoff = `lock.parentMtp`). For each non-coinbase
   transaction, when every input coin exists in `set`, check BIP 68 right before `checkSpends`. Without `lock`
   (only genesis, in `createNode`) skip both.
4. `src/sim/wallet.ts`: `PaymentOptions` gains optional `fee` (an exact fee that replaces `rate × estimate`),
   `locktime`, `sequence` (every input) and `version`. The defaults (0, `0xffffffff`, 2) keep old payments identical.
5. `src/sim/taproot-wallet.ts`: `buildTaprootSpend` gains an optional last argument
   `{ locktime?, sequence?, version? }` with the same defaults.
6. `src/verify-taproot.ts`: `template()` also accepts `<n> CLTV|CSV DROP <key> CHECKSIG`. `<n>` must be exactly the
   bytes `scriptNumberPush(n)` makes (round trip), with at most 5 data bytes; anything else stays
   `Unsupported tapscript template`. Run the lock check **before** the signature, as the script would: a wrong or
   empty signature with an unsatisfied lock reports the lock error.
7. `test/sim-network.test.ts`: "rejects first-seen conflicts" now meets the replacement rules. Rename it and expect
   the code it now gets (Claude expects `insufficient fee`); say what you changed in your report.
8. `src/index.ts`, `scripts/play.ts` (`timelocks` command, and in `tour`), `playground/main.ts` (section 11 and a
   nav link), `test/style.test.ts` (new files, including the `timelock-` test prefix), `README.md`.

## The story (`runTimelocks`)
**People** (`keyFromWords('timelock <name>')`, P2WPKH `bcrt1q…`): `alice`, `bob`, `shop`, `backup`, `heir`, `miner`,
`crowd 1` … `crowd 6`. One node, `SIM_PARAMS`. Every block pays the miner. Each try runs on the current node and
never changes it.

**Steps.** "tip" is the height before the step's actions.

1. **setup.** Mine blocks 1–100. At tip 100 the miner spends block 1's coinbase in one funding transaction, outputs
   in this order: Alice 1,000,000 (coin c1), 400,000 (c2), 300,000 (c3), 200,000 (c4), 600,000 (c5); crowd 1–6
   100,000 each; change to the miner. Fee = 10 × the vsize of the draft with a 72-byte placeholder signature, as the
   Taproot funding did: 451 vB, 4,510 sats. Txid `9c17b64e74820bd6667f7585efebe16608f16a9d8febd9f924263a37655a22f7`.
   Mined in block 101.
2. **stuck** (tip 101). Alice pays Bob 100,000 from c1 at 5 sat/vB: payment A, 141 vB, 561 WU, fee 705, txid
   `925530d221c441aa429f25c1e55e3cabcbc9a28da26e2b012ee8a0ca12af82a9`. Crowd 1–6 each pay the shop 50,000 at
   20 sat/vB (141 vB, fee 2,820). The miner's 3,000 WU block 102 takes three crowd payments (crowd 5 and 6 are
   561 WU, the rest 562, so the order is 5, 6, 1) and weighs 2,588 WU. A waits with crowd 2, 3 and 4.
3. **bump** (tip 102). Tries, all against A:
   - same fee, Bob gets 1 sat more (fee 705) → `insufficient fee` (extra 0 < 141);
   - fee 805 (`fee` option) → `insufficient fee` (extra 100 < 141);
   - adds coin c2, fee 950: 209 vB, 833 WU, 4.55 sat/vB → passes rules 3 and 4, then `replacement-failed`.
   Then the bump B: c1 at 25 sat/vB, fee 3,525, 141 vB, 561 WU, txid
   `4fbba09142d9dfc0de8b871a3dddaf1465af72f98db88b9149fa218df213994d`. A leaves the mempool. Last try: re-sending
   A → `insufficient fee` (705 < 3,525).
4. **confirmed** (tip 102). The 3,000 WU block 103 takes B, crowd 2 and crowd 3; crowd 4 waits and goes into block
   104 (no cap). The mempool is empty at tip 104.
5. **post-dated** (tip 104). Alice signs Bob a payment P: c3 → Bob 100,000 at 10 sat/vB, `nLockTime` **107**,
   sequence `0xfffffffe`. Tries: mempool at tip 104 → `non-final`; a block 105 containing P → `bad-txns-nonfinal`;
   the same payment with sequence `0xffffffff` is accepted at once, because the lock is then ignored (record it as
   a passing try, then throw it away). Mine 105 and 106. At tip 106 P is still `non-final` (the next block is 107,
   and 107 < 107 is false). Mine 107. At tip 107 P is accepted; block 108 includes it.
6. **date-lock** (tip 108). Alice signs a payment Q: c4 → Bob 100,000 at 10 sat/vB, `nLockTime` T = block 108's
   timestamp = 1,767,290,400, sequence `0xfffffffe`. MTP at tip 108 is 1,767,287,400 (50 minutes before T).
   Tries: mempool → `non-final`; a block 109 containing Q → `bad-txns-nonfinal`, although block 109's own time is
   already 10 minutes past T. At tip 113 the MTP equals T exactly and Q is still `non-final`. Mine to tip 114
   (MTP = T + 600). Q is accepted; block 115 includes it.
7. **vault** (tip 115). Internal key: Alice's x-only key. Tree `[backup leaf, heir leaf]`:
   - backup leaf, 37 bytes: `56 b2 75 20 <backup x> ac` (`OP_6 CSV DROP <key> CHECKSIG`);
   - heir leaf, 38 bytes: `01 7d b1 75 20 <heir x> ac` (`125 CLTV DROP <key> CHECKSIG`).

   Address `bcrt1p2j7fz9cu0npqy4hqyjr76cpq395dhkkrgkqz2hy9yrja3sztwd8qr2gey6`. Alice funds it from c5: outputs
   vault 250,000, vault 250,000, change 98,040 to Alice; fee 1,960 (10 × 196 vB); txid
   `c18ffd5d119a8cdc206edc8a7b60da3796b707e831948d65a2590bfb65216420`. Mined in block 116.
8. **backup** (tip 116). The backup key spends vault output 0 to its own address, 10 sat/vB: 125 vB, fee 1,250,
   witness items 64, 37 and 65 bytes. Tries at tip 116:
   - sequence 6 → `non-BIP68-final`; a block 117 containing it → `bad-txns-nonfinal`;
   - sequence 1 (BIP 68 passes) → `script-verify-failed`, detail `Locktime requirement not satisfied`;
   - version 1 with sequence 6 (BIP 68 does not apply) → same detail;
   - sequence `0x80000006` (bit 31 switches BIP 68 off) → same detail.
   Mine 117–120: still `non-BIP68-final` at tip 120. Mine 121: the coin now has 6 confirmations; the spend with
   sequence 6 is accepted and block 122 includes it.
9. **heir** (tip 122). The heir spends vault output 1 to its own address, 10 sat/vB: 126 vB, fee 1,260, witness
   items 64, 38 and 65 bytes. Tries at tip 122:
   - `nLockTime` 122 (already final) → `script-verify-failed`, detail `Locktime requirement not satisfied`;
   - `nLockTime` 125 with sequence `0xffffffff` → same detail (the lock would be ignored, so CLTV refuses);
   - `nLockTime` 500,000,000 (a date, not a height) → same detail;
   - `nLockTime` 125, sequence `0xfffffffe` → `non-final`.
   Mine 123–125. At tip 125 the spend is accepted; block 126 includes it. The story ends at height 126.

Every step has a short summary, the heights, the mempool's txids, and its tries (label, code, reason, and for
script failures the `verifySpend` detail), plus the views the CLI and page need. Sign **after** setting
`version`, `nLockTime` and `nSequence`: all three are signed.

## The traps (get these right, and say in comments where they matter)
1. A lock time names the **last block that cannot** include the payment: lock 107 → first block 108. The mempool
   tests the **next** block (tip + 1).
2. `nLockTime` is ignored when every input's sequence is `0xffffffff`. That is why CLTV fails when the spending
   input's own sequence is `0xffffffff`.
3. Date locks compare with the MTP of the **previous** 11 blocks (BIP 113), strictly less than; never the new
   block's own timestamp.
4. Heights and dates must not be mixed: below 500,000,000 is a height, at or above is a date.
5. BIP 68 needs version ≥ 2 (compare as **unsigned**: `0xffffffff` counts as ≥ 2). Bit 31 switches it off, bit
   22 means 512-second units, and only the low 16 bits count.
6. "6 blocks" means 6 confirmations: `minHeight = coinHeight + 6 − 1`, so the first allowed block is
   `coinHeight + 6`.
7. Time-based relative locks start from the MTP of the block **before** the coin's block (`max(coinHeight − 1, 0)`).
8. CSV order: negative first, then the bit-31 NOP, then version, the input's bit 31, the type and the size.
9. Script numbers are little-endian sign-magnitude: 6 is `OP_6`, 125 is `01 7d`, 128 is `02 80 00`, −1 is
   `OP_1NEGATE`. These two opcodes accept up to 5 bytes, not the usual 4.
10. `version`, `nLockTime` and `nSequence` are all inside the signature. Set them before signing.
11. Rules 3 and 4 both apply: the replacement pays at least the old fee, **and** the extra pays 1 sat/vB for the
    replacement's own size. Extra = size exactly is enough; one sat less is not.
12. The diagram uses fee per **weight**. A 208 vB replacement paying 1,045 (5.02 sat/vB) still loses to a 141 vB
    payment paying 705 (5.00 sat/vB), because 1,045 / 832 < 705 / 561. "Equal" is not an improvement.
13. Compare fee rates with BigInt cross-multiplication. Never divide, never use floats.
14. Finality and BIP 68 are checked in **blocks** too: a miner cannot get around them.
15. Milestones 8–11 stay byte-for-byte the same.

## Tests (write first, watch them fail, then implement)
1. Core's vectors: all 59 `coreVectors` rows through `checkLockTimeVerify` / `checkSequenceVerify` with
   `BigInt(operand)`; exact error texts. `scriptNumberPush` / `decodeScriptNumber` round trips for −1, 0, 1, 16, 17,
   125, 127, 128, 255, 256, 65,535, 2³¹, 2³² and 2³⁹ − 1; 6 bytes throw.
2. Finality edges: lock 0; lock = height (not final) and height − 1; date = cutoff (not final) and cutoff − 1; every
   sequence final; 499,999,999 against 500,000,000.
3. BIP 68: coin at 116 with sequence 6 fails at height 121 and passes at 122. Time: coin at height h with
   `mtpAt(h − 1) = M` and sequence `0x00400002` (1,024 s) gives `minTime = M + 1,023`, so it fails at
   `parentMtp = M + 1,023` and passes at `M + 1,024`. Version 1 and bit 31 are ignored; two inputs take the larger
   lock; a coin at height 0 uses ancestor 0.
4. Real blocks: all 29 transactions in blocks 482,683 and 620,394 are final at their own heights (cutoff 0 is
   enough: the only date lock is ignored). The 7 enforced locks are not final at height = their lock time. The 4
   ignored locks are final even at height 1.
5. Diagram (`compareDiagrams(new, old)`, chunks as `[fee, weight]`):
   ```text
   [[706, 561]]  vs [[705, 561]]              → better      [[705, 561]]  vs [[705, 561]]             → equal
   [[950, 833]]  vs [[705, 561]]              → unordered   [[1045, 832]] vs [[705, 561]]             → unordered
   [[100, 400]]  vs [[200, 400]]              → worse       [[846, 561]]  vs [[705, 561]]             → better
   [[3000, 600]] vs [[1000, 400], [500, 400]] → better      [[1600, 900]] vs [[1000, 400], [500, 400]] → unordered
   [[1100, 400]] vs [[1000, 400], [500, 400]] → unordered
   ```
   Rules: fee 846 against 705 (extra 141 = 141 vB) is accepted, 845 is not; 100 conflicts are fine and 101 give
   `too many potential replacements` (plain fake entries are enough).
6. Mempool and blocks in the simulator: every new code above at least once, including
   `txn-same-nonwitness-data-in-mempool` (for example a Taproot key-path spend signed twice with different
   `auxRand`); one replacement that conflicts with **two** pending payments; a reorg-style `rebuildMempool` call
   with a lower lock context drops a payment that is no longer final; the updated network test.
7. Tapscript leaves: build and verify both shapes; a non-minimal `<n>` (for example `01 06` or `02 7d 00`) →
   `Unsupported tapscript template`; `OP_1NEGATE` → `Negative locktime`; an unsatisfied lock with an empty or wrong
   signature reports the lock error; with the lock satisfied, an empty signature gives the false-top-stack text and
   an extra item gives `Stack size must be exactly one after execution`.
8. The story: every step, number and try above, and the final height 126.
9. Milestones 8–11: `runJourney()`, `runUpgrade()`, `runDifficulty()` and `runTaproot()` still equal their results
   JSON files.
10. Speed: `runTimelocks()` under 5 s in Node; `timelockSteps()` yields during setup; a browser-hash run like
    `test/sim-taproot-browser.test.ts`.

## Show it off
- **CLI:** `npm run play -- timelocks` prints each step in a few lines: heights, payments with vB, fee and rate,
  the block contents, and each try with its code and reason. No internal flags.
- **New playground experiment "11 · Fee bumps and time locks":**
  - **Start** runs the setup with progress, pulling steps between animation frames, as section 10 does.
  - **The queue:** pending payments as bars sorted by fee rate, with the 3,000 WU block line. Alice's payment is
    labelled in text, and after the bump the old one is marked "replaced".
  - **The timeline:** a ruler of heights 101–126 marking lock 107 → first block 108, date T → first block 115,
    vault coin 116 → backup from block 122, and heir lock 125 → first block 126.
  - **The vault picture:** Alice (key path, any time), backup (6 blocks after the coin confirms), heir (after block
    125), in text as well as colour.
  - **Tries:** each step lists its tries with ✓ or ✗, the code, and the reason. The list must wrap on a phone.
  - **Accessibility:** update the live region only when the step changes or the setup ends.
  - **Limits:** one short line per step (15 words or fewer); keyboard and reduced motion work; no sideways scroll at
    375 px; playground JS stays under **100 kB gzip**.
- **README:** row 12 ("Fee bumps and time locks: RBF, nLockTime, BIP 68, CLTV, CSV" — proof: "59 Core CLTV/CSV test
  rows, 11 real lock times in blocks 482,683 and 620,394, full fee-bump and time-lock story test"); Status and
  "Play with it"; the limits below. Remove "No locktime, sequence, or CSV rules." and "timelocks" from the tapscript
  line. Change the RBF line to what is still missing (see below).

## Not in scope (do not build; list it in the README)
- CPFP, package relay, TRUC (version 3) rules, sibling eviction and unconfirmed chains; cluster size limits.
- Mempool size limits, eviction and fee estimation; sigop-adjusted sizes (plain weight and vsize are used).
- Core v30+'s 0.1 sat/vB relay fees: this model keeps 1 sat/vB for both.
- Replacements during a reorg rebuild: a returned payment that conflicts with a pending one is dropped.
- Timelocks in P2WSH, P2SH or legacy scripts, and inside `OP_IF` branches (as in Lightning); only the two Taproot
  leaf shapes, with minimal number pushes (Core accepts other pushes there).
- Core wallet's anti-fee-sniping (setting `nLockTime` to the current height); the real blocks show it.
- The 2015–2016 activation of CLTV and CSV; they are always active here.
- Everything still listed under milestones 8–11's limits.

## Rules
- Do not edit the fixtures. Change existing code **only** as listed in "Small changes to existing code".
- Files under 400 lines; functions under 50 lines; no `console` in `src/`; no `any`; immutable data.
- New files obey the 110-character limit and are added to `test/style.test.ts`.
- New `src/` code imports hashing only from `src/hash.ts`, so the browser build keeps working.
- Coverage stays at 80% or more **per file**.
- In your report, link files with relative paths only (for example `docs/timelock-results.json`), never a full
  path on this computer.

## When you finish
Run `npm run typecheck`, `npm test`, `npm run coverage` and `npm run playground:build`. Report:
- the files you added or changed;
- the test count, results and coverage;
- the JS bundle size;
- how long `runTimelocks()` takes in Node;
- the real numbers: every txid, vB, weight and fee above, each block's contents, the vault address, and each try's
  code, reason and detail;
- what the old first-seen network test gets now;
- confirmation that milestones 8–11's numbers are unchanged;
- anything you were unsure about.

You cannot see the page, so say so. Do not claim something passed unless you ran it.
