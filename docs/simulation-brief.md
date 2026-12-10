# Milestone 8 brief for Codex: one payment, end to end (a tiny simulated network)

You are Codex, building milestone 8. Afterwards Claude will read every file, run the tests, mutation-test them, and try
the page in a real browser. Before you start, read:
- `README.md` and `docs/segwit-review.md` (its follow-ups);
- `src/transaction.ts`, `src/sighash.ts`, `src/verify-input.ts`, `src/block.ts`, `src/address.ts`, `src/ecdsa.ts`,
  `src/der.ts`;
- `scripts/playground.ts` (`keyFromWords`) and `playground/ui/mining.ts`.

Work only inside this folder. There is no network access; do not install packages. Do not run git: save your files in
the folder and Claude will commit them.

## Goal
Until now the library **checks** real Bitcoin data. This milestone lets it **play out a payment** the way the network
does, using the code you already have:

1. **Bob** makes an address.
2. **Alice's wallet** picks a coin, adds change, sets the fee, and signs.
3. **Nodes** check the payment and keep it in a mempool.
4. **A miner** picks the best fee rates, writes the coinbase, and guesses a nonce.
5. **Every node** checks the block again, updates its coin list, and Bob counts confirmations.
6. **Two miners win at once**: nodes split, then follow the chain with the most work.
7. **Cheats** are rejected, each with a clear reason.

Everything is in memory and deterministic: no sockets, no clock, no randomness. Messages between nodes are **raw
bytes**, so every node parses what it receives.

Soft-fork activation (old vs new nodes, BIP 9 voting) is **not** in scope; it is the next milestone. Taproot is not in
scope.

## Already checked by Claude, with this repo's own code
- `segwitSighash` + `sign()` + `encodeDER()` rebuild BIP 143's native P2WPKH witness **byte for byte**, from
  the unsigned transaction:
  - key `619c3350…3286feb9`; amount 600,000,000; sigHash `c37af311…478cb670`;
  - signature `304402203609e17b…e67eebee01`; pubkey hash `1d0f172a…e33f71a1`.

  This works because `sign()` is plain RFC 6979 with no extra randomness. The fixture is
  `test/fixtures/segwit.json` → `bip143[0]`.
- The coinbase scriptSig of block 482683 starts `037b5d07`, and block 620394's starts `036a7709`. These are the
  BIP 34 heights.
- In both fixture blocks, the coinbase pays **exactly** subsidy + fees:
  - 482683: 1,250,000,000 + 6,817,877;
  - 620394: 1,250,000,000 + 112,657.

  The fees come from the fixture's `prevTxs`, which cover every input (51 inputs in 482683 and 35 in 620394).
- Summing every halving gives a total supply of 2,099,999,997,690,000 sat. The last non-zero subsidy is 1 sat, after
  32 halvings.
- Toy bits `0x2000ffff` give a target of `0xffff << 232`, so about **256 tries** per block. `checkProofOfWork`
  returns **false** for such a block today, because of its mainnet limit.
- Dust thresholds: P2WPKH is (31 + 67) × 3 = **294** sat; P2PKH is (34 + 148) × 3 = **546** sat.
- Block 112 in the scenario (below) has room for 5 payments under a 4,000 WU cap:
  - the header and transaction count take 81 × 4 = 324 WU;
  - the coinbase takes 580 WU (P2WPKH payout, commitment, height `0170` plus a 4-byte extra-nonce push);
  - that leaves 3,096 WU;
  - each 1-in-2-out P2WPKH payment weighs 560–562 WU (141 vB).
- The page's toy mempool gives the numbers in test 8 when the code skips what does not fit and keeps trying.

## Settings
`src/sim/params.ts` exports a `ChainParams` type and `SIM_PARAMS`:

| Field | `SIM_PARAMS` value | Why |
|---|---|---|
| `network` | `'regtest'` | addresses start `bcrt1q`, so nobody mistakes them for mainnet |
| `bits` | `0x2000ffff` | fixed difficulty, about 256 tries per block; no retargeting |
| `powLimit` | `bitsToTarget(0x207fffff)` | regtest's limit |
| `halvingInterval` | `210000` | mainnet schedule, so blocks pay 50 BTC |
| `coinbaseMaturity` | `100` | as mainnet |
| `maxBlockWeight` | `4000000` | consensus limit |
| `genesisTime`, `blockSpacing` | `1767225600`, `600` | block *h* has timestamp `genesisTime + 600h` |

Transactions use version 2, locktime 0 and sequence `0xffffffff`. Block headers use version `0x20000000`.

Every coinbase has:
- scriptSig = `encodeHeight(height)`, then the extra-nonce as a fixed 4-byte push (`04` + 4 bytes, little-endian);
- a 32-byte zero witness (the reserved value);
- a witness commitment output, even in a block with no other payments (as Core's miner does).

So the coinbase's size never depends on the fees or the extra-nonce.

## What to build
New code lives in `src/sim/`. Every file must stay under 400 lines.

| File | Contents |
|---|---|
| `params.ts` | `ChainParams`, `SIM_PARAMS`, `MAX_MONEY` (21,000,000 BTC in sat), `subsidy(height, params)` |
| `coinbase.ts` | `encodeHeight(h)` (BIP 34, see trap 1); `isCoinbase(tx)`; `buildCoinbase({ height, value, payoutScript, extraNonce, witnessCommitment })` |
| `utxo.ts` | `UtxoSet` (immutable map from outpoint to `{ value, scriptPubKey, height, coinbase }`); `applyTransaction(set, tx, height)` → new set or a rejection; `coinsFor(set, script)` |
| `validate.ts` | `checkTransaction(tx)` (no context needed); `checkBlockTransactions(...)` (needs the parent's coin list): the rules below |
| `chain.ts` | `NodeState`; `createNode(params, genesisBytes)`; `acceptBlock(node, raw)`; `acceptTransaction(node, raw)`; `tip`, `confirmations(node, txid)`, `balance(node, script)`. Each function returns `{ node, result }` and never changes its input. A successful `acceptBlock` result says whether the tip changed and, on a reorg, which blocks were dropped and added and which txids went back to the mempool |
| `mempool.ts` | the relay rules below; remove confirmed and conflicting payments; take back payments after a reorg |
| `wallet.ts` | `estimateVsize(inputs, outputs)`; `selectCoins`; `buildPayment`; `signP2wpkhInput(tx, index, coin, privateKey)`; `signPayment` |
| `miner.ts` | `selectByFeeRate(entries, capacityWeight)` (pure: id, weight and fee only; highest fee rate first, ties to the first seen; skip what does not fit and keep trying; compare rates as `feeA × weightB` vs `feeB × weightA`, never with floats); `buildBlockTemplate(node, { payoutScript, maxWeight? })`, where `maxWeight` is the **whole** block, so it first reserves the header and the coinbase's weight; `mineBlock(template, { noncesPerExtraNonce? })` → raw block bytes |
| `genesis.ts` | `makeGenesis(params)`: a coinbase paying an OP_RETURN with the text `mini bitcoin genesis`, mined to the toy target. As in Core, its output is never added to the coin list |
| `journey.ts` | `journeySteps()`: a generator that yields one plain-data step at a time (the setup also yields progress every 10 blocks); `runJourney()` collects every step into an array. The scenario is below. The CLI, the page and the tests all read the same steps |

**Small changes to existing code** (and no others):
- `block.ts`:
  - `checkProofOfWork(header, powLimit = MAINNET_POW_LIMIT)`. Mainnet behaviour stays the same.
  - Export `findWitnessCommitment(coinbase)` and use it in `checkWitnessCommitment`. This is a review follow-up.
- `playground/ui/segwit.ts`: use `findWitnessCommitment` instead of its own copy.
- `keys.ts`: move `keyFromWords` here from `scripts/playground.ts`, and have that file import it.
- `index.ts`: export `src/sim/*`.

## Rules the nodes enforce
**Any transaction (`checkTransaction`):**
- at least one input and one output;
- each output value ≤ `MAX_MONEY`, and their sum ≤ `MAX_MONEY`;
- no outpoint used twice in one transaction (see trap 12);
- a coinbase has exactly one input with a null outpoint (32 zero bytes, vout `0xffffffff`), and its scriptSig is 2–100
  bytes;
- other transactions have no null outpoints.

**Blocks (`acceptBlock`):** reject with a code, and leave the node unchanged, if any of these fail:
1. The parent is known. Orphan blocks are not supported; say so in the reason.
2. `header.bits === params.bits`, and `checkProofOfWork(header, params.powLimit)` passes.
3. The merkle root matches the txids.
4. `checkWitnessCommitment` is ok.
5. `blockWeight` ≤ `params.maxBlockWeight`.
6. The first transaction is the coinbase, and it is the only one.
7. The coinbase scriptSig starts with `encodeHeight(height)`.
8. The coinbase pays ≤ `subsidy(height) + fees`. Fees are inputs minus outputs, taken from the **coin list**, never from
   the transaction.
9. Every input exists in the parent's coin list, updated by the earlier transactions in this block. So spending inside
   the block is allowed, and spending one coin twice is not.
10. Coinbase outputs are mature: spend height − coin height ≥ `coinbaseMaturity`.
11. Inputs sum to ≥ outputs.
12. `verifySpend(tx, i, coin)` passes. Always run it; do not cache results (Core caches script checks, but this is a
    toy).

After a block is accepted:
- The node stores it with its **own snapshot** of the coin list and its total work. Work per block is
  `2^256 / (target + 1)`.
- If its total work is **greater** than the tip's, it becomes the tip. If equal, the block seen first stays the tip.
- On a reorg, payments from the dropped branch go back to the mempool only if they are still valid on the new tip.
  Payments confirmed in the new branch, or conflicting with it, leave the mempool.

**Mempool (`acceptTransaction`):** these are relay policy, not consensus.
- all the consensus checks above, against the tip's coins; spend height = tip + 1;
- a coinbase is never accepted;
- no input that another mempool payment already spends (first seen wins; no RBF);
- every input is confirmed (no chains of unconfirmed payments);
- fee ≥ 1 sat/vB, using `vsize`;
- no output below its dust threshold (294 sat for P2WPKH, 546 sat for P2PKH).

**Reject codes.** A rejection is `{ ok: false, code, reason }`: `code` is stable and tests check it; `reason` is one
plain-English sentence. Codes marked * are ours. The rest are Bitcoin Core's own reject strings, so a reader can search
for them in Core's source.

| Code | When |
|---|---|
| `prev-blk-not-found` | unknown parent |
| `bad-diffbits` / `high-hash` | wrong `bits` / hash above the target |
| `bad-txnmrklroot` | merkle root mismatch |
| `unexpected-witness` / `bad-witness-merkle-match` / `bad-witness-nonce-size` | no commitment but witnesses / wrong commitment / bad reserved value |
| `bad-blk-weight` | too heavy |
| `bad-cb-missing` / `bad-cb-multiple` / `bad-cb-length` / `bad-cb-height` / `bad-cb-amount` | the coinbase rules, in that order |
| `bad-txns-vin-empty` / `bad-txns-vout-empty` / `bad-txns-prevout-null` | empty inputs / empty outputs / a null outpoint outside a coinbase |
| `bad-txns-vout-toolarge` / `bad-txns-txouttotal-toolarge` | one output / the output total above `MAX_MONEY` |
| `bad-txns-inputs-duplicate` | one input listed twice |
| `bad-txns-inputs-missingorspent` | coin missing, or already spent (also inside one block) |
| `bad-txns-premature-spend-of-coinbase` | immature coinbase |
| `bad-txns-in-belowout` | outputs greater than inputs |
| `script-verify-failed`* | `verifySpend` failed |
| `coinbase` / `txn-mempool-conflict` / `unconfirmed-input`* / `min relay fee not met` / `dust` | the mempool rules, in the order above |

## Wallet rules
- `estimateVsize(i, o)` = ⌈10.5 + 68i + 31o⌉, for P2WPKH only. It must give 110, 141, 209 and 277 for 1/1, 1/2, 2/2
  and 3/2 inputs/outputs.
- `buildPayment` with *n* inputs:
  - fee = `estimateVsize(n, 2)` × rate;
  - change = inputs − amount − fee;
  - if the change is below 294 sat, drop it and let it join the fee. A payment with no change still needs
    inputs − amount ≥ `estimateVsize(n, 1)` × rate;
  - if the money is not enough, throw "insufficient funds".
- `selectCoins` adds coins until `buildPayment` succeeds: largest first, then oldest first (by height, then block
  order, then output index), so the choice is always the same.
  - It only picks coins that are mature and confirmed.
  - It must **skip coins already spent by a payment waiting in the mempool**, or the wallet would double-spend itself
    (trap 13).
- `signP2wpkhInput`:
  - scriptCode is `76a914{hash160(pubkey)}88ac`;
  - the sighash is `segwitSighash(…, coin.value, SIGHASH_ALL)`;
  - the witness is `[DER ‖ 01, 33-byte pubkey]`;
  - throw if the key's hash does not match the coin's program.
- Outputs are ordered [payee, change]. That is fine for a toy, but a real wallet would shuffle them for privacy; say
  so in a comment.

## The scenario (`runJourney`)
Keys come from `keyFromWords`, using the words `alice`, `bob`, `miner one`, `miner two` and `someone`. There are three
nodes: N1, N2 and N3.
- Miner one builds its templates from N1's state; miner two builds from N3's.
- Wallets read their coins from N1.
- A broadcast hands the same bytes to each node in the order N1, N2, N3, unless a step says otherwise.

| Step | What happens | Must be true |
|---|---|---|
| setup | Genesis. Miner one mines heights 1–110 to itself, and every node accepts them | all tips at 110 |
| fund | Miner one pays Alice 1,000,000 sat at 2 sat/vB; miner one mines block 111 | Alice owns one coin of 1,000,000 |
| 1 Bob | Bob's address from his key | starts `bcrt1q`; it decodes back to his key hash |
| 2 Alice | Pays Bob 300,000 at **7 sat/vB** | estimate 141 vB, fee **987**, change **699,013**; real vsize ≤ 141 |
| 3 nodes | Broadcast | all three accept it into their mempool |
| 4 busy | Miner one pays `someone` 100,000 sat five times, at 30, 22, 15, 3 and 1 sat/vB | all accepted; each uses a different coin (coinbases 2–6) |
| 5 miner | Miner two builds a template for a whole block of at most **4,000 WU** (its own policy, like the page's 1,000 vB toy block) and mines block 112 | 5 of the 6 payments fit: Alice's is in, and the 1 sat/vB one waits. Coinbase = 5,000,010,857 sat (50 BTC + 10,857 in fees). Report the nonce and the number of tries |
| 6 check | Broadcast block 112 | all accept; Bob has 1 confirmation and a balance of 300,000 |
| 7 wait | Miner one mines 113 and 114, with no cap | Bob has 3 confirmations; every mempool is empty |
| 8 race | `someone` pays itself 50,000 at 5 sat/vB: payment X, sent **only to N2 and N3** (it hasn't reached N1). Miner one mines 115a; miner two mines 115b, which includes X. N1 receives 115a first; N2 and N3 receive 115b first | the tips differ: with equal work, the first seen wins |
| 9 settle | Miner one mines 116 on 115a and broadcasts it | every tip is 116 on the 115a branch; N2's and N3's results report the reorg, and X is back in their mempools; Bob still has 5 confirmations |
| 10 cheats | Each cheat below is sent to N1 | each is rejected with its code; N1's state is unchanged |

**Cheats.** Cheat blocks are mined for real (correct proof of work, merkle root and commitment), so only the cheat
breaks a rule. Cheat payments are built by hand where the wallet would refuse (it never picks an immature coin).

| Cheat | Code |
|---|---|
| Alice spends again the 1,000,000-sat coin she spent in step 2 | `bad-txns-inputs-missingorspent` |
| Alice signs a new payment of 100,000 to Bob from her change; Bob's output becomes 100,001 before it reaches N1 | `script-verify-failed` |
| A block at height 117 whose coinbase pays 1 sat more than allowed | `bad-cb-amount` |
| A block whose nonce does not meet the target | `high-hash` |
| Miner two spends its coinbase from block 112 (spend height 117, so 5 blocks old) | `bad-txns-premature-spend-of-coinbase` |
| One payment lists the same input twice | `bad-txns-inputs-duplicate` |
| A block holds two payments that spend the same coin | `bad-txns-inputs-missingorspent` |

## The traps (get these right, and say in comments where they matter)
1. **BIP 34 height.** Core writes `CScript() << height`:
   - 0 → `00`;
   - 1–16 → `OP_1`…`OP_16` (`51`…`60`);
   - otherwise, a minimal little-endian push with a sign byte: 17 → `0111`, 128 → `028000`, 256 → `020001`,
     840000 → `0340d10c`.

   Because the scriptSig must be ≥ 2 bytes, always push an extra-nonce after the height.
2. **Halvings need BigInt.** JavaScript's `>>` works on 32-bit numbers: `5000000000 >> 1` gives 352,516,352, not
   2,500,000,000, and `>> 33` acts like `>> 1`. Use `BigInt`. After 64 halvings the subsidy is 0.
3. **Maturity boundary.** A coinbase from height *h* can be spent in a block at *h* + 100, not *h* + 99. The mempool
   uses spend height = tip + 1.
4. **Why BIP 34 matters here.** Without the height, two coinbases paying miner one 50 BTC are byte-identical, so they
   get the same txid and the second coin overwrites the first (the BIP 30 problem). Test that they differ.
5. **The fee is never written down.** It is inputs − outputs, using the coin list's values. SegWit signatures also
   commit to those values (BIP 143), so verify with the coin from the coin list, not with anything the sender claims.
6. **Estimate before signing.** Signatures change the size, so estimate with a 72-byte signature item (DER plus the
   sighash byte). Low-s signatures are 71 or 72 bytes, rarely fewer, so the real vsize can be lower and the rate paid
   a little higher. Test `real ≤ estimate`.
7. **Recompute the merkle root** whenever the coinbase changes (fees, extra-nonce). The witness commitment uses the
   other transactions' wtxids, with a zero leaf for the coinbase, so it can be computed before the coinbase is
   finished.
8. **Extra-nonce.** When the nonces for one extra-nonce run out, increase the extra-nonce, rebuild the coinbase and
   recompute the merkle root. Test it with `noncesPerExtraNonce: 4`.
9. **No shared mutation.** Each stored block keeps its own coin-list snapshot. A rejected block or payment returns the
   same node object it was given.
10. **Reorg and the mempool.** Re-check returned payments against the new tip; never keep a payment that conflicts
    with it.
11. **Toy proof of work.** Keep `checkProofOfWork`'s mainnet default. The simulation passes `params.powLimit` and also
    checks that `bits` equals `params.bits`.
12. **Duplicate inputs** in one transaction (CVE-2018-17144). Each input alone looks unspent, so check the
    transaction as a whole.
13. **The wallet must not double-spend itself** while earlier payments wait in the mempool.

## Tests (write first, watch them fail, then implement)
1. **`subsidy`** at heights 0, 209,999, 210,000 and 840,000 (3.125 BTC); 1 sat after 32 halvings; 0 after 33 and
   after 64+. The sum over all halvings is 2,099,999,997,690,000.
2. **`encodeHeight`**: the table in trap 1. The two fixture blocks' real coinbases start with
   `encodeHeight(height)`.
3. **Real coinbase value.** For blocks 482683 and 620394, build the coin list from the fixture's `prevTxs`. The
   coinbase-amount rule passes, and fails with `bad-cb-amount` when the coinbase pays 1 sat more.
4. **Wallet:**
   - the estimates 110, 141, 209 and 277;
   - the page example (fee 987, change 699,013);
   - dust change joins the fee: coins 1,000,000 + 400,000, pay 1,390,000 at 47 sat/vB → one output, fee 10,000;
   - "insufficient funds";
   - signed payments pass `verifySpend`, and fail when the coin's value differs.
5. **BIP 143 byte for byte:** `signP2wpkhInput` on `bip143[0]`'s unsigned tx, input 1, with amount 600,000,000 and key
   `619c3350…`, gives exactly the published witness (signature and pubkey).
6. **Oracle:** the wallet's signatures verify with `@noble/secp256k1` (test only).
7. **Coin list:** spend, missing coin, already-spent coin, duplicate input, and the old set unchanged after an apply.
8. **`selectByFeeRate` with the learning page's toy mempool.** Use weight = vB × 4 and capacity 4,000 WU. Entries
   arrive in this order: A … H, then Alice.

   | Entry | A | B | C | D | E | F | G | H | Alice |
   |---|---|---|---|---|---|---|---|---|---|
   | vB | 141 | 209 | 110 | 250 | 141 | 110 | 300 | 209 | 141 |
   | sat/vB | 30 | 22 | 15 | 11 | 9 | 5 | 3 | 2 | *r* |

   | Alice's rate *r* | Alice | Used | Fees (sat) | Order |
   |---|---|---|---|---|
   | 7 | in | 992 vB | 15,484 | A B C D E Alice F G H |
   | 6 | in | 992 vB | 15,343 | A B C D E Alice F G H |
   | 5 | waits (F was seen first) | 961 vB | 15,047 | A B C D E F Alice G H |
   | 1 | waits | 961 vB | 15,047 | A B C D E F G H Alice |
   | 40 | in | 992 vB | 20,137 | Alice A B C D E F G H |

   The page and the code must agree.
9. **Mining:**
   - the found header meets the toy target;
   - `checkProofOfWork(header)` is false, and `checkProofOfWork(header, SIM_PARAMS.powLimit)` is true;
   - the extra-nonce path changes the coinbase and the merkle root, and the block is still accepted.
10. **Every block rule** gives its own code, in a separate test each:
    - unknown parent, wrong bits, bad proof of work, merkle mismatch;
    - missing or wrong commitment;
    - coinbase not first, two coinbases, a scriptSig of 1 or 101 bytes, wrong BIP 34 height;
    - overpaying by 1 sat;
    - immature spend: at +99 it fails, at +100 it passes;
    - double spend inside a block, duplicate input;
    - an output value > `MAX_MONEY`;
    - weight over the limit;
    - a bad signature, and outputs greater than inputs.
11. **Mempool:**
    - accepts a good payment;
    - rejects each of: a conflict, a missing input, an unconfirmed parent, a fee below 1 sat/vB, a dust output, a bad
      signature, and an immature coinbase;
    - removes payments on confirmation, and takes them back after a reorg.
12. **Forks:**
    - with equal work, the first seen stays the tip;
    - with more work, the node switches;
    - a payment found in both branches is not duplicated;
    - a conflicting payment is dropped;
    - confirmations update.
13. **Journey:**
    - running it twice gives identical block hashes;
    - every "Must be true" cell above holds;
    - each cheat gets its code from the cheats table;
    - final balances: Bob 300,000, Alice 699,013.
14. All existing tests pass, and coverage is ≥ 80% per file.

## Show it off
- **CLI:** `npm run play -- journey` prints each step in a few lines: who acted, the real values (address, txid, fee,
  vsize, block hash with its leading zeros marked, nonce, tries, confirmations) and each node's ✓/✗. Then it prints the
  cheats with their reasons. Add it to `HELP` and to `tour`.
- **New playground experiment "07 · Follow one payment":**
  - **Start:** a Start button runs the setup. Show progress while 110 blocks are mined, and keep the page responsive:
    pull steps from `journeySteps()` between animation frames.
  - **Steps:** Back and Next move through the steps. Each step shows:
    - the actor;
    - one short line, **15 words or fewer**;
    - the real values;
    - three node chips (✓/✗ and tip height);
    - a strip of each node's last six blocks, so the fork in step 8 is visible.
  - **Cheats:** one button per cheat, showing N1's code and reason.
  - **Limits:**
    - few words; the numbers do the talking;
    - it works with the keyboard and with reduced motion;
    - playground JS stays under **100 kB gzip**.
- **README:**
  - add row 8 to the milestones table ("Simulated network: wallet, mempool, miner, node checks, reorg" — proof:
    "BIP 143 signature reproduced, real coinbases' reward + fees, full journey test");
  - update Status and "Play with it";
  - list what is still not built (next section).

## Not in scope (do not build; list it in the README)
- Real peer-to-peer networking.
- Difficulty retargeting, and timestamp rules (median time past, the future limit).
- Locktime, sequence and CSV rules.
- RBF, CPFP, package relay, ancestor fee rates, and unconfirmed chains in the mempool.
- Mempool size limits, eviction, and fee estimation.
- Coin selection beyond largest-first.
- Sigop limits, and any script beyond what `verifySpend` supports.
- Orphan blocks and headers-first sync, and saving state to disk.
- Soft-fork activation (milestone 9) and Taproot.

## Rules
- Do not edit the fixtures. Change existing code **only** as listed in "Small changes to existing code".
- Files under 400 lines; functions under 50 lines; no `console` in `src/`; no `any`; immutable data.
- New files obey the 110-character limit and are added to `test/style.test.ts`.
- New `src/` code imports hashing only from `src/hash.ts`, so the browser build keeps working.

## When you finish
Run `npm run typecheck`, `npm test`, `npm run coverage` and `npm run playground:build`. Report:
- the files you added or changed;
- the test count, results and coverage;
- the JS bundle size;
- how long `runJourney()` takes in Node;
- the scenario's real numbers: each payment's fee and vsize, which payments waited in step 5, the nonces and tries,
  and the block hashes of 112, 115a, 115b and 116;
- anything you were unsure about.

You cannot see the page, so say so. Do not claim something passed unless you ran it.
