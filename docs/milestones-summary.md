# Mini Bitcoin: all 13 milestones

A learning copy of Bitcoin in TypeScript. The elliptic-curve math, hashing, parsing and checks
are written by hand. Each milestone's code was built with OpenAI Codex from a written brief,
then reviewed, tested and fixed by Claude before it was committed.

Never use this code with real keys or real money: it is not constant-time and not hardened.

## The four steps

| Step | Milestones | In one line |
|---|---|---|
| The math | 1–2 | Make keys and signatures from scratch |
| Read real Bitcoin | 3–7 | Read real blocks and check real signatures, legacy and SegWit |
| A small network | 8–10 | Wallets, mempool, miners and nodes; forks; difficulty and time |
| Modern features | 11–13 | Taproot, fee bumps and time locks, the full Script engine |

## Milestone by milestone

| # | What it added | How we know it works | Commit | Review |
|---|---|---|---|---|
| 1 | secp256k1 point math with BigInt | Known private key gives the known public key | `47dc4b3` | [batch 1](batch-1-review.md) |
| 2 | ECDSA sign and verify, RFC 6979, strict DER | Published vector; 200 matches with a test-only library | `47dc4b3` | [batch 1](batch-1-review.md) |
| 3 | Read raw block and transaction bytes | Blocks 0, 170, 100000, 100002 hash and round-trip | `47dc4b3` | [batch 2](batch-2-review.md) |
| 4 | Check a real P2PK / P2PKH input | All 8 spending inputs, including Satoshi → Hal Finney | `47dc4b3` | [batch 2](batch-2-review.md) |
| 5 | Proof of work | Header hash is at or below the target from `bits` | `47dc4b3` | [batch 2](batch-2-review.md) |
| 6 | Base58Check, WIF, Bech32/Bech32m; offline playground | Core's 70 valid + 70 invalid key vectors, BIP 173/350 | `1cb2392` | [addresses](addresses-review.md) |
| 7 | SegWit v0: witness, txid/wtxid, weight, BIP 143 | 13 BIP 143 vectors; blocks 482,683 and 620,394; 89 inputs | `395f8ac` | [segwit](segwit-review.md) |
| 8 | Network: wallet, mempool, miner, 3 nodes, reorg | Real coinbase rewards; one payment's journey; 7 cheats refused | `f29cc08` | [simulation](simulation-review.md) |
| 9 | Soft and hard forks: BIP 9 voting, chain split | Core's version-bits rules; SegWit and Taproot heights | `eb4ad09` | [upgrade](upgrade-review.md) |
| 10 | Difficulty: retargets, timestamp rules, time warp | Core's formula and rounding; two real mainnet retargets | `c0a312e` | [difficulty](difficulty-review.md) |
| 11 | Taproot: Schnorr, bc1p, key and script paths | 19 BIP 340 vectors; BIP 341 vectors; 2 mainnet spends | `41b8bbd` | [taproot](taproot-review.md) |
| 12 | Fee bumps and time locks: RBF, BIP 68, CLTV, CSV | 59 Core CLTV/CSV rows; 11 real lock times | `6c41ce4` | [timelock](timelock-review.md) |
| 13 | Core's Script engine, relay rules, HTLC route | 1,284 Core script rows; 500 Core sighash vectors | `1ddf597` | [script](script-review.md) |

Milestones 1–5 and the first playground arrived together in the first commit.

## What changed, step by step

- **Steps 1–2 (milestones 1–7): from math to real data.** First the code could only multiply
  points and sign. Then it could read real mainnet blocks and prove that real old payments,
  and later SegWit payments, were signed by the right key.
- **Step 3 (milestones 8–10): from checking to living.** The code stopped only *reading* Bitcoin
  and started *running* a small one: Alice pays Bob, miners build blocks, three nodes check
  every rule, and the most-work chain wins a fork. Then miners vote on new rules, an old node
  and a new node disagree, and difficulty moves with hashrate.
- **Step 4 (milestones 11–13): modern Bitcoin.** Taproot hides spending paths inside one address.
  Fee bumps and time locks make payments that wait. Finally, a general Script engine translated
  from Bitcoin Core v32.1 checks every script type and drives a hash-time-locked payment route.

## Where it stands (after milestone 13)

- 67 test files, 3,666 tests, all passing.
- Coverage: 99.31% statements, 98.47% branches, 100% functions, 99.78% lines.
- Playground JavaScript: 95.24 kB gzip, works offline.
- GitHub CI (Node 24): typecheck, tests with coverage, and the playground build all pass.
- Measured story results are saved as six `*-results.json` files in this folder.

Try it: `npm run play` for the whole tour, `npm run playground` for the browser lab.
Stories: `journey`, `upgrade`, `difficulty`, `taproot`, `timelocks`, `htlc`
(for example `npm run play -- htlc`).

## How close is it to real Bitcoin?

A rough estimate, not a measurement:

| Area | Status |
|---|---|
| Script and signatures | Matches Bitcoin Core (passes Core's own test files) |
| Transaction rules (amounts, locks, fees) | Matches Bitcoin Core |
| Block rules | Most; a few checks still missing (below) |
| Mempool and relay policy | Some: RBF yes; CPFP, packages, eviction, fee estimates no |
| The real chain | Toy chain only; real blocks are checked one by one |
| Wallet | Basic: keys from words, largest-first coin choice |
| Network between computers | None: nodes are objects in one program |
| Saving to disk and syncing | None: everything lives in memory |

## What is left

1. **Block rules:** signature-operation limit (80,000 sigop cost), BIP 30 (no reused txids),
   the duplicate-transaction merkle trick (CVE-2012-2459), and historical rule heights
   (BIP 34, 65, 66 and others).
2. **The real chain:** follow real blocks in order while keeping a coin list (UTXO set).
3. **Network:** Bitcoin's message format over TCP: handshake, `inv`/`getdata`, headers,
   compact blocks, peer finding.
4. **Disk and sync:** block files, a stored coin database, restart, headers-first download.
5. **Mempool policy:** CPFP, package relay, TRUC (version 3), size limits, fee estimation.
6. **Wallet:** BIP 32/39 seed words and HD keys, descriptors, PSBT.

Two good candidates for milestone 14: the block rules (finishes consensus; proof from Core's
`tx_valid.json` / `tx_invalid.json`) or the wallet (many official BIP test vectors).

Detailed limits are listed in the [README](../README.md#simulation-limits-and-next-work).
