# Mini Bitcoin in TypeScript

Bitcoin's main rules, written from scratch in TypeScript to learn how they really work: elliptic-curve
keys, signatures, transactions, blocks, mining, SegWit, Taproot, time locks and Bitcoin Core's Script
engine. Each part is checked against Bitcoin Core's own test files, published BIP vectors or real
mainnet data.

**Try it:** the [browser playground](https://senter44.github.io/mini-bitcoin-typescript/) runs entirely
in your browser. On your own machine, `npm run play` gives the command-line tour.

> **Learning project only.** The crypto is hand-written and not constant-time. Never use it with real
> keys or real money.

## Milestones
| # | Milestone | Proof it works |
|---|---|---|
| 1 | secp256k1 point math with BigInt | Test vectors: known private key → known public key |
| 2 | ECDSA sign + verify | Verify a signature from a published test vector |
| 3 | Parse raw block + transaction bytes | Re-hash the genesis block header → its known hash |
| 4 | Verify a real legacy (P2PKH) transaction input | Signature check passes on a real mainnet transaction |
| 5 | Proof-of-work check | Header hash ≤ target from the difficulty bits |
| 6 | Addresses, WIF and offline playground | Core's 70 valid/70 invalid key vectors, BIP 173/350, mainnet outputs |
| 7 | SegWit v0 parsing, hashes and verification | 13 BIP 143 vectors, two real blocks, all 89 spending inputs |
| 8 | Simulated network: wallet, mempool, miner, node checks, reorg | BIP 143 signature reproduced, real coinbases' reward + fees, full journey test |
| 9 | Soft and hard forks: BIP 9 voting, old vs new nodes, chain split | Core's version-bits rules, SegWit and Taproot activation heights, full upgrade test |
| 10 | Difficulty and time: retargeting, timestamp rules, time-warp attack | Core's retarget formula and compact rounding, two real mainnet retargets, full difficulty story test |
| 11 | Taproot: Schnorr signatures, bc1p addresses, key and script paths | all 19 BIP 340 vectors, BIP 341's 7 trees and 7 key-path signatures, two mainnet Taproot spends from block 709,635, full Taproot story test |
| 12 | Fee bumps and time locks: RBF, nLockTime, BIP 68, CLTV, CSV | 59 Core CLTV/CSV test rows, 11 real lock times in blocks 482,683 and 620,394, full fee-bump and time-lock story test |
| 13 | Script engine and HTLCs: Core's interpreter, relay rules, hash-time-locked payments | all 1,284 Core script test rows, 500 Core signature-hash vectors, full HTLC route story test |

All 13 milestones on one page: [docs/milestones-summary.md](docs/milestones-summary.md).

## How it was built

The repository owner chose each milestone and approved every commit. For each milestone:

1. A written brief set the scope, the proof and the rules ([`docs/*-brief.md`](docs/)).
2. OpenAI Codex wrote the code and tests from the brief (`docs/*-codex-report.md`).
3. Claude reviewed the result and fixed what it found; each review lists its checks (`docs/*-review.md`).

Bitcoin Core code translated in milestone 13 is credited in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Status

Milestones 1-13 are implemented. A general Script engine verifies legacy, P2SH, SegWit v0 and tapscript
spends. It is translated from Bitcoin Core v32.1; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
Blocks enforce consensus flags; the mempool additionally enforces relay flags and rechecks failures
under block flags. Alice routes an HTLC through Bob to Carol, then both refund an offline payment.
Full replace-by-fee lets a higher-fee payment replace pending conflicts. Absolute and relative locks
apply in both the mempool and blocks; the earlier time-lock story still ends at height 126.
Taproot adds BIP 340 Schnorr signatures, BIP 341 key tweaking,
bech32m addresses, key-path spending and BIP 342 script execution. One deterministic address hides
Alice's key path, a backup key, and a Carol + Dave leaf; all three paths are mined and verified.
The difficulty simulation follows changing hashrate, bounded retargets,
timestamp rules and a time-warp attack rejected by a second node with testnet4's BIP 94 fix.
The rule-upgrade simulation replays miner voting, SegWit activation,
an old miner's rejected theft, a healed soft fork, and a permanent larger-block chain split.
The deterministic in-memory simulation builds and signs payments,
relays raw bytes to three nodes, mines toy blocks, checks coins and rewards, and resolves forks by total work.
SegWit v0 adds witness serialization, txid/wtxid,
weight and virtual size, BIP 143 amount-aware signatures, and block witness commitments.
Native and P2SH-wrapped P2WPKH/P2WSH, plus legacy P2SH multisig, join the verifier.
Base58Check addresses, WIF private-key formats, and Bech32/Bech32m witness addresses
are also available in the offline playground.
The offline browser lab explores keys, signatures, addresses,
transaction tampering, block headers, merkle trees, and toy mining using the real
library with handwritten SHA-1, SHA-256, RIPEMD-160, and HMAC-SHA256 browser adapters.
Batch 1 provides handwritten BigInt secp256k1,
SEC1 keys, RFC 6979 deterministic ECDSA, and strict DER encoding. Batch 2 adds
legacy transaction/block parsing, canonical CompactSize, hashing, merkle trees,
mainnet proof of work, and P2PK/P2PKH input signature verification.

Run `npm run typecheck`, `npm test`, and `npm run coverage`. Coverage enforces
80% statements, branches, functions, and lines per source file. The Node 24 CI
workflow runs typechecking and coverage after `npm ci`; its remote result must
be checked separately. No network is needed to run the installed test suite.

Tests check mainnet blocks 0, 170, 100000, and 100002 against saved API values,
round-trip every transaction's bytes, and verify all eight spending inputs
(one P2PK and seven P2PKH). Fixture provenance is recorded in `test/fixtures/`.
Batch-1 tests retain the fixed signature vector and 200 reproducible comparisons
against the test-only noble library. The interpreter uses Core's lax DER parser when strict flags
are absent; the public DER/SEC1 decoders remain strict. High-s signatures are valid without LOW_S.

This educational implementation is not constant-time and must not be used with
real keys. It is not a full consensus validator: input verification checks a
supplied previous transaction, not whether its output is unspent. Legacy and witness v0 support
every 32-bit hash type with Core's ALL/NONE/SINGLE/ANYONECANPAY semantics, including the legacy
SINGLE bug. OP_CODESEPARATOR and legacy FindAndDelete follow Core's script-code rules.
The low-level BIP 143 API accepts a caller-prepared scriptCode (no length prefix).
Uncompressed witness keys are valid in blocks and refused by relay policy.
Witness address encoding/decoding
supports versions 0-16. Taproot verification supports all seven hash types, annexes and Merkle proofs;
the simulation wallet signs DEFAULT only. Taproot needs every input's spent output in input order.
Unless ANYONECANPAY is used, signatures commit to every input's amount and scriptPubKey.
Block parsing checks syntax and complete consumption;
callers separately compare the computed merkle root and call `checkProofOfWork`.
The standalone proof-of-work check does not verify contextual difficulty; simulation nodes do.

## Play with it

```text
npm run playground                  # open the playground at the printed local URL
npm run playground:build            # offline-ready assets in dist/playground; serve with a static HTTP host
npm run play                        # the whole tour
npm run play -- keys my secret words
npm run play -- sign gm from Bangkok
npm run play -- genesis             # block 0 and its newspaper headline
npm run play -- tx 1                # Satoshi -> Hal Finney: verify, then try to forge it
npm run play -- tx 4                # picks 4-7: native, wrapped, P2WSH, and mixed 2017 spends
npm run play -- segwit              # txid/wtxid, witness mutation, weight and spent-amount demos
npm run play -- journey             # one payment, three nodes, mining, a fork, and seven rejected cheats
npm run play -- upgrade             # miner voting, SegWit activation, soft fork and permanent hard fork
npm run play -- difficulty          # retargets, two clocks, miner departures and a time-warp attack
npm run play -- taproot             # one address, three spending paths, seven rejected cheats
npm run play -- timelocks           # fee bump, post-dated cheque, date lock, backup and heir vault
npm run play -- htlc                # secret-locked route, script stepper data, policy and refunds
npm run play -- mine 20             # mine a toy block; each extra zero bit doubles the time
npm run repl                        # a Node prompt with every function loaded
```

The [live playground](https://senter44.github.io/mini-bitcoin-typescript/) is rebuilt from `main` by
GitHub Actions, only after typechecking and the full test suite pass.

In the REPL, try `tour()`, `mine(18)`, `showKeys('any words')`, or the library directly:
`verify(sign(sha256(text('hi')), 7n), sha256(text('hi')), publicKeyFromPrivate(7n))`.
Keys made from words are a toy: never use this code with a real key or real money.

Experiment 07, **Follow one payment**, runs the same `journeySteps()` generator as the CLI and tests.
Start shows setup progress between animation frames; Back and Next reveal real fees, txids, mining attempts,
node tips, the fork's last six blocks, and reorg results. Each cheat button reveals N1's rejection code and reason.
It uses native keyboard-accessible buttons and respects the playground's reduced-motion setting.
Alice pays Bob 300,000 sat at 7 sat/vB: fee 987 sat and change 699,013 sat.
The 4,000 WU miner includes five payments and leaves the 1 sat/vB payment waiting.
Regtest addresses start `bcrt1q`; difficulty is fixed at toy bits `0x2000ffff`, not mainnet difficulty.

Experiment 09, **Keep ten minutes**, shares `difficultySteps()` with the CLI and tests.
Start yields after each block; Back and Next compare nine periods, two clocks and two nodes.
Bars show first-to-last average minutes within each period (15 gaps in a complete period), with a
10-minute marker and a 60-minute display cap; printed values remain uncapped. Periods 0-8 cover blocks
0-143; block 144 starts period 9 and shows the final retarget separately through the node difficulty.
The five rule buttons probe a saved snapshot at tip 31, including identical future-block bytes accepted
after advancing only the receiving clock. These probes never replace the story's nodes.

This simulation uses 16-block periods, a 9,600-second timespan, and hashrate measured in tries per
600 seconds. Retargets preserve Bitcoin's first-to-last off-by-one, compact truncation and 4× bounds.
The honest miner uses `max(MTP + 1, clock)`; the warp miner alternates minimal timestamps with a
future-limit timestamp at each period's end. The second node enforces BIP 94's boundary timestamp
rule. Earlier experiments keep fixed difficulty and their original bytes.

Experiment 10, **Taproot**, shares `taprootSteps()` with the CLI and tests. Start yields after every
setup block; Back and Next explain the keys, tree, address, funding, spending and rule checks.
The address picture labels shown data, hidden scripts and sibling hashes; each spend card can select
its disclosure view. Size bars show P2WPKH 110 vB versus key path 99, backup 125 and two-key leaf 150.
Fees are exactly 10 sat/vB. The seven checks use the unchanged node snapshot after block 101.
Bob's comparison payment is signed to the miner but never sent. Results are in
[`docs/taproot-results.json`](docs/taproot-results.json).

The key path is smallest and most private: nobody learns a backup tree exists. Script paths reveal
only the chosen leaf, the internal key and sibling hashes. This toy's two-key leaf is not cheaper
than P2WSH multisig; MuSig2 key combining, which could hide cooperation inside one signature, is not built.
Taproot rules follow witness checking (`witness: true`), without another activation parameter.
Historically Taproot locked in at 687,284 and activated at 709,632; the mainnet fixtures are three
blocks later. The historical exception at 692,261 is not replayed by this simulation.

Experiment 11, **Fee bumps and time locks**, shares `timelockSteps()` with the CLI and tests.
Start yields during setup; Back and Next follow nine steps. The queue shows pending payments by fee
per weight, with a 3,000 WU block line; Alice's old payment is marked replaced. A height ruler and
vault diagram explain the three spending paths, with each failed try's code and reason.
Alice's 705-sat payment waits; her 3,525-sat replacement confirms in block 103. Lock 107 first allows
block 108. Date locks use the parent's median of up to eleven timestamps, never the new block's time.
The vault confirms in 116; backup spends in 122 and the heir in 126. Results, including every try,
are in [`docs/timelock-results.json`](docs/timelock-results.json); column names describe each compact row.
The model uses 1 sat/vB for both minimum and incremental relay fees (Core v30+ uses 0.1 sat/vB).
Replacement compares complete cumulative fee diagrams using weight units and exact BigInt products.
CLTV, CSV, BIP 68 and BIP 113 are always active here; their 2015–2016 activation is not replayed.

Experiment 12, **Scripts and HTLCs**, shares `htlcSteps()` with the CLI and tests. Setup yields after
each block. Back and Next show the route, amounts, shared hash, expiries and disposable-snapshot tries.
The stepper replays the engine's actual opcode traces, including skipped branches and failing checks.
The sandbox runs separate unlocking and locking scripts under block or relay rules, without usable
signatures or lock checks. Each text box is limited to 10,000 characters. The trace lists at most
300 steps and the top 8 stack items of each; items over 24 bytes are shortened.
Carol reveals the first secret in block 104; Bob reads that block's witness and claims in block 105.
For the offline route, Bob refunds in block 112 before Alice in block 117. Expiries shrink so Bob
has blocks 112–116 to use a last-minute secret before Alice can refund. Claims remain possible
after expiry until the coin is spent. Lock fees are 1,600 sats and claim/refund fees are 1,500 sats.
The 1,000-sat routing spread is before these on-chain fees.
Measured results are in [docs/htlc-results.json](docs/htlc-results.json); long script/witness hex is
split into consecutive chunks there. Tests compare the complete bytes against the unchanged fixture.

The mempool keeps Core v28/v29's pair: `script-verify-failed` for a consensus failure, or
`non-mandatory-script-verify-flag` for a relay-only failure. Its detail is Core's exact error text.
Core v30+ merged these into `mempool-script-verify-flag-failed`; that single code is not modelled.
Unknown witness and Taproot leaf versions are consensus-valid but discouraged by relay policy;
native v1/32 alone invokes Taproot, and native pay-to-anchor is supported.

### Simulation limits and next work

Experiment 08, **Upgrade the rules**, shares `upgradeSteps()` with the CLI and tests.
Start yields after each mined block; Back and Next show voting windows, node decisions, witness bytes,
and the last six blocks during the healed and permanent splits. Five buttons reveal measured cheat rejections.
The live region announces step changes and completion, rather than every mining frame.
The seven-row chart labels miners with text; its line marks the threshold of 12 votes.

The teaching period is 16 blocks, keeping regtest's 75% ratio: 12/16 = 108/144.
Counts are 0, 8, 11, 12, 12, 0, 0 across periods 0–6 (the final period is incomplete).
Lock-in starts at 64, enforcement at 80; ACTIVE miners stop signalling.
The state machine follows Core's lock-in-before-timeout order, rather than BIP 9's original timeout-first text.
Old nodes receive stripped bytes and follow the stronger valid chain; N2's fork-height rule prevents reunion.
Its 8,000,000 WU cap permits 2,000,000 stripped bytes in this model, not BCH's full historical 8 MB capacity.
This intentionally replays 2016–2017 software. Today's Core buries SegWit at a fixed height.

- No real peer-to-peer networking, orphan blocks, headers-first sync, or disk persistence.
- No testnet 20-minute minimum-difficulty exception or BIP 94's associated base-bits change.
- No `PermittedDifficultyTransition` or headers presync.
- No proposed mainnet time-warp fixes; mainnet has none today.
- 16-block periods are noisy: one lucky period moves the next retarget a lot. In this run, doubling the
  hashrate at block 16 raised difficulty (×1.00 → ×1.75 → ×2.27) but did not visibly speed up blocks.
  Bitcoin's 2,016-block periods average most of that luck away.
- No network-adjusted time: this model uses the node's own clock, as current Core does.
- No payments, fees or miner economics in the difficulty story.
- No CPFP, package relay, TRUC (version 3) rules, sibling eviction, unconfirmed chains or cluster size limits.
- No mempool size limits, eviction or fee estimation; wallet coin selection is largest-first only.
- No sigop-adjusted sizes: fees, rates and replacements use plain weight and vsize.
- No replacements during reorg rebuilds: returned payments conflicting with pending ones are dropped.
- No wallet anti-fee-sniping (setting nLockTime to the current height); real block fixtures demonstrate it.
- No signature-operation counting or block sigop limit.
- No Core script/signature caches or parallel script checks.
- No additional standard-output, scriptSig-size/push-only relay, per-type witness-size, or new-type dust rules.
- No Lightning channels, onion routing, penalty transactions or invoices: only the HTLC script is demonstrated.
- No historical P2SH or BIP 66 activation heights. BIP 147 NULLDUMMY follows SegWit activation in the
  upgrade story; it is always active in the other stories, matching their current-rule setup.
- No BIP 148 (UASF) or BIP 91; the scenario shows only miner voting.
- No old-node warnings about unknown version bits.
- No MuSig2, FROST or other key combining; the key path belongs to one person.
- No unspendable NUMS internal key for script-only outputs.
- No Taproot wallet signing with hash types other than DEFAULT; the verifier supports all seven types.
- No Taproot PSBT fields (BIP 371), BIP 86 key derivation, descriptors or batch verification.
- No replay of Taproot's 2021 Speedy Trial activation; experiment 08 already demonstrates BIP 9 voting.
- No replay protection (SIGHASH_FORKID) or other Bitcoin Cash rules beyond the modelled fork-block size
  and larger limit. Bob's coin exists on both branches; replay-safe spending is not simulated.
- No buried-deployment implementation; the simulation deliberately counts votes.

Simulation rejection `decode-failed` additionally identifies malformed wire bytes.
The lower-level parsers and signature verifier remain separate from contextual simulation validation.

The Keys panel and `play keys` show compressed/uncompressed P2PKH addresses,
P2WPKH and compressed WIF. Experiment 06, **Read an address**, decodes the network,
type, witness version, hash/program, scriptPubKey and checksum; use the four presets
or change a character to catch a typo. Legacy testnet/regtest prefixes are shared,
so the reader reports both. The CLI and transaction byte viewer label historic P2PK
outputs as having no address, with the key's P2PKH form shown as an explorer convention.

The transaction picker includes four SegWit-era payments. Inspect marker/flag and witness
bytes, compare txid with wtxid, or change one input's supplied spent amount: BIP 143
signatures fail while legacy signatures remain valid. The mixed 2017 transaction has both.
Block 620394 shows the stored and computed witness commitment, witness root, and block weight.
The browser uses `playground/data/segwit-picks.json`, an offline subset generated by
`node scripts/make-playground-segwit.mjs`; tests keep it equal to the authoritative fixture.
It does not load the full previous-transaction collection.

SegWit tests round-trip all six BIP 143 signed examples and check all 13 published sighashes.
They check every transaction ID, byte size and weight in blocks 482683 and 620394,
their witness commitments, and all 89 fixture inputs, including legacy P2SH in a SegWit transaction.

## How it works

```text
raw tx bytes --> parseTransaction --> inputs, outputs, witness
                                          |
              each input + the previous output it spends (scriptPubKey and amount)
                                          |
        +---------------------------------+---------------------------------+
        |                                 |                                 |
  legacy and P2SH                  SegWit v0                         Taproot (witness v1)
  scriptSig + scriptPubKey         witness, P2WPKH / P2WSH           key path or tapscript leaf
  legacy signature hash            BIP 143 signature hash            BIP 341 signature hash
        |                                 |                                 |
        +---------------------------------+---------------------------------+
                                          |
                 Script engine (Bitcoin Core v32.1 rules, consensus or relay flags)
                                          |
                  ECDSA on secp256k1 (DER signature, SEC1 key)  or  Schnorr (BIP 340)
                                          |
                               valid, or Core's error name

block bytes --> 80-byte header --> hash256 --> hash <= target(bits)?
         |
         +--> txids  --> merkle root  == header's merkle root?
         +--> wtxids --> witness root == commitment in the coinbase?
```

**Why SegWit exists.** Before SegWit, anyone relaying a transaction could change its signature
bytes slightly without breaking it. That changed its txid, which broke chains of unconfirmed payments.
SegWit moves signatures into a separate witness that the txid does not cover, and BIP 143 signatures
also sign the amount being spent, so a signer always knows the fee. Old nodes still accept SegWit
blocks: to them the new outputs look like anyone can spend them, so the change was a soft fork.
Witness bytes count less towards the block limit (weight), which also gave blocks more room.

`parseTransaction(bytes, offset)` returns `{ tx, next }`; `parseHeader` returns
`{ header, next }`; `parseBlock` returns `{ header, transactions }` and rejects
trailing bytes. Integer readers return `{ value, next }`. CompactSize and output
satoshis use bigint; versions are signed int32. Parsed structures are frozen,
and byte fields return defensive copies because typed arrays cannot be frozen.
The functions also accept caller-built readonly transaction objects and never
mutate them; callers control the ownership of those objects' byte arrays.

Outpoints, header hash fields, and `merkleRoot` inputs/outputs use raw internal
hash order. Only displayed txids and block hashes reverse the digest bytes.
Proof of work reads the digest as a little-endian number and enforces the mainnet
target limit. ECDSA receives the sighash digest unchanged, reads it big-endian,
and does not hash it again. DER decoding excludes the trailing hash-type byte.
`verify` accepts high-s; `isLowS` supplies an optional policy check.

For the math, see the learning notes on
[private key to public key](https://senter44.github.io/learning-notes/bitcoin-ecc/04-private-to-public.html),
[ECDSA signatures](https://senter44.github.io/learning-notes/bitcoin-ecc/06-signatures.html)
and [mining difficulty](https://senter44.github.io/learning-notes/bitcoin-ecc/11-mining-difficulty.html).
