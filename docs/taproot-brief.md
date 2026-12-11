# Milestone 11 brief for Codex: Taproot (Schnorr signatures, bc1p addresses, key and script paths)

You are Codex, building milestone 11. Afterwards Claude will read every file, run the tests, mutation-test them, and
try the page in a real browser. Before you start, read:
- `README.md`, `docs/difficulty-brief.md` and `docs/difficulty-review.md` (milestone 10 and its follow-ups);
- `src/point.ts`, `src/keys.ts`, `src/hash.ts`, `src/sighash.ts`, `src/verify-input.ts`, `src/address.ts`,
  `src/script.ts`, `src/transaction.ts`;
- everything in `src/sim/`, especially `wallet.ts`, `validate.ts`, `mempool.ts`, `journey-data.ts` and the
  `difficulty-*.ts` files;
- `playground/ui/difficulty.ts`, `scripts/difficulty.ts`, `test/sim-difficulty*.test.ts`, `test/oracle.test.ts` and
  `test/helpers.ts` (copy their patterns);
- `test/fixtures/taproot.json` (new, written by Claude; do not edit it).

Work only inside this folder. There is no network access; do not install packages. Do not run git: save your files in
the folder and Claude will commit them.

## Goal
Taproot (2021) is the newest kind of Bitcoin output. One `bc1p…` address hides several ways to spend:

1. **Key path.** The owner signs with one Schnorr signature (always 64 bytes). Nobody can tell that other ways exist.
2. **Script path.** A backup plan, written as small scripts ("leaves") in a Merkle tree. To use one, you show only
   that leaf, plus a short proof that it was in the tree. The other leaves stay secret.

This milestone builds Schnorr signatures (BIP 340), Taproot outputs and spending rules (BIP 341), two simple
tapscript templates (BIP 342), and a story:

- Alice makes one address. Her own key is the key path. Leaf A is a backup key kept in a safe. Leaf B needs
  Carol **and** Dave together.
- A miner's old SegWit wallet pays her three coins. She spends coin 1 by key path, coin 2 with the backup key,
  coin 3 with Carol and Dave.
- The page compares sizes, shows what each spend reveals, and runs seven cheats that real nodes reject.

Everything is in memory and deterministic, as in milestones 8–10.

## Already checked by Claude (sources and numbers)
Read on 2026-12-11: BIP 340, 341, 342 and 350 (github.com/bitcoin/bips, master); Bitcoin Core master
`src/script/interpreter.cpp` (taproot branch of `VerifyWitnessProgram`, `ExecuteWitnessScript`,
`EvalChecksigTapscript`, `SignatureHashSchnorr`, `CheckSchnorrSignature`, `ComputeTapleafHash`,
`ComputeTapbranchHash`, `ComputeTaprootMerkleRoot`, `VerifyTaprootCommitment`), `interpreter.h`, `script.h`,
`script_error.cpp`, `kernel/chainparams.cpp`; and the mempool.space API for two mainnet transactions.

Claude's own calculator (only `node:crypto` and BigInt, no project code) reproduced **everything** in
`test/fixtures/taproot.json`: all 19 BIP 340 vectors (signatures byte for byte; each invalid vector fails for its
stated reason), all 7 BIP 341 trees (leaf hashes, roots, tweaks, output keys, scriptPubKeys, addresses, control
blocks), all 7 BIP 341 key-path inputs (tweaked keys, `sigMsg`, `sigHash`, and the signature byte for byte), and
both mainnet transactions (txid, weight, every input verifies; adding 1 sat to one input amount breaks **every**
signature). It also computed every story number below, and the project's own `keyFromWords` and `encodeAddress`
gave the same keys and address.

**Tagged hash.** `taggedHash(tag, x) = SHA256(SHA256(tag) ‖ SHA256(tag) ‖ x)`, tag as UTF-8. Tags used:
`BIP0340/aux`, `BIP0340/nonce`, `BIP0340/challenge`, `TapLeaf`, `TapBranch`, `TapTweak`, `TapSighash`.

**Schnorr (BIP 340).** Public keys are **x-only**: 32 bytes, the x coordinate. `lift_x(x)`: fail if `x ≥ p`;
`c = x³ + 7 mod p`; `y = c^((p+1)/4) mod p`; fail if `y² ≠ c`; use `y` if even, else `p − y`.
- **Sign(sk, m, aux)** (`m` is any length): `d' = int(sk)`, fail if 0 or `≥ n`; `P = d'·G`; `d = d'` if `P.y` is even,
  else `n − d'`; `t = bytes(d) XOR taggedHash("BIP0340/aux", aux)`; `rand = taggedHash("BIP0340/nonce", t ‖ x(P) ‖ m)`;
  `k' = int(rand) mod n`, fail if 0; `R = k'·G`; `k = k'` if `R.y` is even, else `n − k'`;
  `e = int(taggedHash("BIP0340/challenge", x(R) ‖ x(P) ‖ m)) mod n`; `sig = x(R) ‖ bytes((k + e·d) mod n)`.
  Verify the result before returning it.
- **Verify(pk, m, sig)**: `P = lift_x(pk)` or fail; `r = sig[0:32]`, fail if `r ≥ p`; `s = sig[32:64]`, fail if `s ≥ n`;
  `e` as above with `r` and `x(P)`; `R = s·G − e·P`; fail if `R` is infinity, if `R.y` is odd, or if `x(R) ≠ r`.
  Never throw for bad input: return `false`.

**Taproot output (BIP 341).**
- `leafHash = taggedHash("TapLeaf", leafVersion ‖ compactSize(script.length) ‖ script)`; tapscript leaf version `0xc0`.
- `branchHash(a, b) = taggedHash("TapBranch", min(a, b) ‖ max(a, b))`, comparing bytes left to right.
- `t = taggedHash("TapTweak", internalKey ‖ merkleRoot)` (no tree: just `internalKey`); fail if `t ≥ n`.
  `Q = lift_x(internalKey) + t·G`. The output key is `x(Q)`; `parity = Q.y & 1`.
- scriptPubKey `0x51 0x20 ‖ x(Q)` (34 bytes); address: witness version 1, **bech32m** (already in `src/bech32.ts`).
- Tweaked private key: `d = d0` if `d0·G` has even y, else `n − d0`; then `(d + t) mod n`. Schnorr signing then
  fixes `Q`'s own parity, so do not negate twice.
- Control block: `(leafVersion | parity) ‖ internalKey ‖ path`, where `path` lists the sibling hashes from the leaf
  upward (33 + 32·m bytes). Follow BIP 341's `taproot_tree_helper`: a tree is a leaf or a pair `[left, right]`.

**Spending rules, in Core's order** (`VerifyWitnessProgram`, only for a **native** version-1 program of 32 bytes).
Error texts are Core's `ScriptErrorString` texts; use them exactly.
1. Empty witness → `Witness program was passed an empty witness`.
2. Annex: if there are at least 2 items and the last one starts with `0x50`, remove it; the signature commits to it.
3. One item left → **key path**: `CheckSchnorrSignature(item, outputKey)`.
4. Otherwise **script path**: `control` = last item, `script` = the one before it.
   Control size not `33 + 32m` with `0 ≤ m ≤ 128` → `Invalid Taproot control block size`.
5. Compute the leaf hash with `control[0] & 0xfe`, walk the path with `branchHash`, tweak bytes 1–32 of `control`
   (the internal key), and compare
   with the output key **and** `control[0] & 1` with Q's parity. Any mismatch (also an invalid internal key or
   `t ≥ n`) → `Witness program hash mismatch`.
6. Leaf version `0xc0` → run the template (below) on the remaining items. Core accepts any other leaf version
   without running it (room for future soft forks); this toy rejects it: `Unsupported leaf version`.

**CheckSchnorrSignature.** Size not 64 or 65 → `Invalid Schnorr signature size`. A 65-byte signature's last byte is
its hash type; `0x00` there → `Invalid Schnorr signature hash type` (a 64-byte signature already means `0x00`). If the
signature message cannot be built (bad hash type, or SINGLE with no output at this index) →
`Invalid Schnorr signature hash type`. Verification fails → `Invalid Schnorr signature`.

**Signature message** (`SignatureHashSchnorr`). `sighash = taggedHash("TapSighash", 0x00 ‖ SigMsg)`; the leading
`0x00` is the epoch, and the fixture's `sigMsg` includes it. Integers are little-endian; every `sha_*` is a
**single** SHA-256 (BIP 143 used double).
- `hash_type` (1); valid only `0x00–0x03` and `0x81–0x83`. `0x00` (DEFAULT) acts as ALL.
- `version` (4), `locktime` (4).
- Unless ANYONECANPAY (`0x80`): `sha_prevouts` (all outpoints), `sha_amounts` (all spent amounts, 8 bytes each),
  `sha_scriptpubkeys` (all spent scriptPubKeys, **each with its compactSize length**), `sha_sequences`.
- If the output type (`hash_type & 3`, DEFAULT counts as ALL) is ALL: `sha_outputs` (all outputs, serialized).
- `spend_type` (1) = `2 × ext_flag + annex_present` (`ext_flag` is 1 for script paths).
- ANYONECANPAY: this input's outpoint (36), amount (8), scriptPubKey with length, sequence (4).
  Otherwise: `input_index` (4).
- If an annex: `sha_annex = SHA256(compactSize(annex.length) ‖ annex)` (the annex keeps its `0x50`).
- If SINGLE: `SHA256(output[input_index])`; no such output → fail (not the legacy "1", not BIP 143's zeros).
- Script path only: `leafHash` (32), `key_version` `0x00`, `codesep_pos` `0xffffffff` (4; no OP_CODESEPARATOR here).

So a Taproot signature commits to **every** input's amount and scriptPubKey, not only its own.

**Two tapscript templates** (BIP 342; checked against `EvalChecksigTapscript` and `ExecuteWitnessScript`):
- `<32-byte key> OP_CHECKSIG` (`0x20 key 0xac`, 34 bytes).
- `<k1> OP_CHECKSIG <k2> OP_CHECKSIGADD … <kn> OP_CHECKSIGADD <m> OP_NUMEQUAL`
  (`0x20 k1 0xac 0x20 k2 0xba … OP_m 0x9c`), with 2 ≤ n ≤ 16 and 1 ≤ m ≤ n (`OP_m` is `0x50 + m`).

Rules, in script order:
- `k1` pairs with the **top** remaining witness item, `k2` with the one below, and so on. So for keys
  `[Carol, Dave]` the witness is `[sig Dave, sig Carol, script, control]`.
- An empty signature does not count and is not checked. A non-empty one must be 64 or 65 bytes and valid (the
  `CheckSchnorrSignature` errors above), with `ext_flag = 1` and this leaf's hash in the signature message.
- A missing item → `Operation not valid with the current stack size` (an earlier bad signature fails first).
- Extra items left below → `Stack size must be exactly one after execution`.
- Single key with an empty signature, or a count ≠ m →
  `Script evaluated without error but finished with a false/empty top stack element`.
- Any other script → `Unsupported tapscript template`. `OP_CHECKMULTISIG` is disabled in tapscript, so do not
  accept the old multisig template here.
- Core also keeps a "validation weight" budget (50 + witness size; each non-empty signature costs 50). It cannot run
  out for these two templates, because each signature adds at least 65 witness bytes. Skip it and say why in a comment.

**Activation and history.** Taproot locked in at block 687,284 (June 2021) and became active at 709,632
(November 2021); Core's `MinBIP9WarningHeight = 711648` is that height plus 2,016. Core now applies Taproot's script
rules to every block except one exception, block 692,261 (listed in `chainparams.cpp` with only P2SH and WITNESS
flags). The two mainnet transactions are in block 709,635, three blocks after activation.

**Dust.** Core's dust limit for a P2TR output is (43 + 67) × 3 = **330 sats** (P2WPKH: (31 + 67) × 3 = 294).

## Settings
No new `ChainParams` field. As in Core, Taproot rules apply whenever a node checks witnesses (`witness: true`).
The story uses `SIM_PARAMS` (SegWit always active, fixed difficulty), network `regtest` (`bcrt1p…`).

## What to build
- `src/schnorr.ts`: `taggedHash(tag, ...parts)`, `liftX(x)` (throws `RangeError`), `xOnly(point)`,
  `schnorrSign(message, privateKey, auxRand = 32 zero bytes)`, `schnorrVerify(signature, message, publicKey)`.
  Real wallets use fresh random `auxRand`; zero bytes keep this toy reproducible (BIP 341's vectors do the same).
- `src/taproot.ts`: `TAPSCRIPT_LEAF_VERSION`, types `TapLeaf` and `TapTree`, `tapLeafHash`, `tapBranchHash`,
  `taprootTree(tree)` (root, and for each leaf: its hash and path, left to right), `taprootTweak(internalKey, root)`
  (`{ tweak, outputKey, parity }`), `taprootPrivateKey(privateKey, root)`, `controlBlock(…)`, and the commitment check.
- `src/sighash.ts`: `taprootSigMsg(tx, index, prevouts, hashType, { annex?, leafHash? })` (epoch included, as in
  the fixture) and `taprootSighash(…)`.
- `src/verify-taproot.ts`: the spending rules and templates above; throw `Error`s with Core's texts.
- `src/address.ts`: `p2trAddress(outputKey, network)`. `src/script.ts`: `isP2TR(script)`.
- `src/sim/taproot-wallet.ts`: build and sign key-path and script-path spends (DEFAULT hash type, 64-byte signatures).
- The story: `src/sim/taproot-story.ts` (`taprootSteps()` generator and `runTaproot()`), `src/sim/taproot-data.ts`
  and `src/sim/taproot-checks.ts`.
- `scripts/taproot.ts`, `playground/ui/taproot.ts` and `playground/ui/taproot.css`.
- Tests `test/taproot-*.test.ts` (library) and `test/sim-taproot*.test.ts` (story); results in
  `docs/taproot-results.json`.

## Small changes to existing code
1. `src/verify-input.ts`: `verifySpend(tx, index, prevout, options)` gains `options.prevouts` (every spent output, in
   input order). A native v1 32-byte program goes to `verify-taproot.ts` when witnesses are checked; without
   `prevouts` → `Taproot needs every spent output`. **P2SH-wrapped v1 is not Taproot**: keep
   `Unsupported witness version` for it, and for every other version or length (Core accepts those as
   anyone-can-spend; list it in the README). Before activation (`witness: false`) nothing changes.
2. `src/sim/validate.ts`: `checkSpends` passes every input's coin as `prevouts`. Keep the reject message
   `Input ${i} failed script verification.` byte for byte (milestone 8's results contain it); the story reads the
   detailed reason from `verifySpend` itself.
3. `src/sim/mempool.ts`: `dustThreshold` returns 330 for P2TR.
4. `src/index.ts`, `scripts/play.ts` (`taproot` command, and in `tour`), `playground/main.ts` (section 10 and a nav
   link), `test/style.test.ts` (new files), `README.md`.

## The story (`runTaproot`)
**People** (`keyFromWords`): `taproot alice`, `taproot backup`, `taproot carol`, `taproot dave`, `taproot bob`,
`taproot miner`. Bob and the miner use P2WPKH (`bcrt1q…`). One node, `SIM_PARAMS`, fee rate **10 sat/vB**.

| Who | x-only public key | y |
|---|---|---|
| Alice (internal key) | `fce99b3992439b7e09ed1849287ece726199237e2b0f58e6264dd85949c68e61` | even |
| Backup | `adb73c411bbbe3d67a5ef8c95600688d5abef14ef4caa078eb183acc07519687` | even |
| Carol | `93c722ec7d298cbe07a9e813d809d861610f6e6a6e3d802b7d9be40aca36325d` | even |
| Dave | `6e08465cc9a665125abbc1afea57a44fb8fb2c542d8ac750d19e4aa42ee06f5d` | even |
| Bob | `7b5fbca101a9f34bab49b3cf5bd1a3a44723ab03b3705759f0a3d05a1f26a906` | odd |

**Alice's tree.** Leaf A = `<backup> OP_CHECKSIG` (34 bytes); leaf B = `<carol> OP_CHECKSIG <dave> OP_CHECKSIGADD
OP_2 OP_NUMEQUAL` (70 bytes); tree `[A, B]`.

| Value | Expected |
|---|---|
| leaf A hash | `d05c4ef17dc8280a4bc456e556d85dbd504386cd92929f318e7460b007cccc94` |
| leaf B hash | `80d8edd3ff50e26366c2331cc717ca6753213f668015317ddad3ac1a7cc5daa3` (smaller, so it goes first) |
| merkle root | `92a21ab0c95915907d64318c81102664f376ea7d7f1f10291bdf7200314c922f` |
| tweak | `1acd741cc0f100f9afbf375ddaf0c9dc6d36f6f06a6305c2813c3c48036ceffd` |
| output key | `42c40be92a2723baaf678e6050658cc5def6008da4eea959da97f2714d468bf5`, parity 0 |
| address | `bcrt1pgtzqh6f2yu3m4tm83es9qevvch00vqyd5nh2jkw6jle8zn2x306sx9f0mr` |
| (same key on mainnet) | `bc1pgtzqh6f2yu3m4tm83es9qevvch00vqyd5nh2jkw6jle8zn2x306su54x5k` |
| control block, leaf A | `c0` ‖ Alice's key ‖ leaf B hash (65 bytes) |
| control block, leaf B | `c0` ‖ Alice's key ‖ leaf A hash (65 bytes) |

**Steps.** Every spend has 1 input and 1 output to Bob; fee = 10 × vsize exactly. Schnorr signatures are always
64 bytes, so the size is known **before** signing: build with placeholder signatures, set the fee, then sign.

| Step | Block | What happens | Expected |
|---|---|---|---|
| `keys` | — | five keys above, plus the miner | the table above |
| `tree` | — | two leaves and the root | leaf hashes, root |
| `address` | — | tweak, output key, address | as above |
| `setup` | 1–100 | the miner mines to its own address (yield after each block) | its first coin matures |
| `funded` | 101 | the miner's P2WPKH wallet spends its block-1 coinbase (5,000,000,000 sats): outputs 0–2 pay 100,000,000 each to Alice's address, output 3 is change | vsize 239 (with a 71- or 72-byte ECDSA signature), fee 2,390, change 4,699,997,610 |
| `key-path` | 102 | Alice alone spends coin 1 (output 0) | witness `[64]`; 99 vB; fee 990; Bob gets 99,999,010 |
| `backup-leaf` | 103 | the backup key spends coin 2 via leaf A | witness `[64, 34, 65]`; 125 vB; fee 1,250; Bob gets 99,998,750 |
| `two-keys-leaf` | 104 | Carol and Dave spend coin 3 via leaf B | witness `[64, 64, 70, 65]`; 150 vB; fee 1,500; Bob gets 99,998,500 |
| `sizes` | — | Bob signs (does not send) a 1-in-1-out spend of his first coin | P2WPKH 110 vB vs 99 / 125 / 150 |
| `checks` | — | seven cheats, below | each reason as listed |

| Spend | Witness bytes (with counts) | Weight | vB |
|---|---|---|---|
| P2WPKH, ECDSA (71–72-byte signature) | 107–108 | 437–438 | 110 |
| Taproot key path | 66 | 396 | 99 |
| Taproot leaf A | 167 | 497 | 125 |
| Taproot leaf B | 268 | 598 | 150 |

(Each also has the 2-byte marker and flag. A bc1p output is 43 bytes; a bc1q output is 31.)
The honest lesson: the key path is the smallest and most private road. Leaves cost more, but you pay only when you
use one, and you reveal only that leaf. In this toy a 2-of-2 leaf is **not** cheaper than P2WSH multisig; the real
saving comes from combining keys into one key path (MuSig2), which is not built here.

**What each spend reveals** (show this): key path — one signature; nobody learns that a tree exists. Leaf A — the
backup key's script, Alice's internal key, and the **hash** of leaf B. Leaf B — the Carol + Dave script, Alice's
internal key, and the **hash** of leaf A.

**Checks** (record the result; do not change the node; use the node as it was right after block 101, when all three
coins are unspent). The node's code is always `script-verify-failed`; also record `verifySpend`'s reason:

| Check | Spends | Reason |
|---|---|---|
| Key-path signature with its last bit flipped | coin 1 | `Invalid Schnorr signature` |
| Alice signed as if coin 1 were worth 100,000,001 sats | coin 1 | `Invalid Schnorr signature` |
| Alice's ECDSA signature (existing `sign`, DER, plus `0x01`) in the key path | coin 1 | `Invalid Schnorr signature size` |
| A valid 64-byte signature plus a `0x00` byte | coin 1 | `Invalid Schnorr signature hash type` |
| Bob invents leaf `<bob> OP_CHECKSIG`, signs it, and reuses leaf A's control block | coin 2 | `Witness program hash mismatch` |
| Leaf B with Carol's signature and an empty item for Dave | coin 3 | `Script evaluated without error but finished with a false/empty top stack element` |
| Leaf A with its control block cut to 64 bytes | coin 2 | `Invalid Taproot control block size` |

## The traps (get these right, and say in comments where they matter)
1. x-only keys: a key and its negation share one x. Negate the private key when its point has odd y.
2. Key-path signing uses the **tweaked** key; script-path signing uses the leaf's own key, untweaked.
3. `TapBranch` sorts its two inputs; the control block's path goes from the leaf **upward**.
4. The parity bit lives in `control[0] & 1`; a wrong parity is a commitment mismatch.
5. Taproot only for **native** v1 with exactly 32 bytes. P2SH-wrapped v1 is not Taproot.
6. The signature message needs **every** spent output. A wrong amount anywhere breaks every signature.
7. Each `sha_*` is single SHA-256; `sha_scriptpubkeys` includes each script's length byte.
8. A 64-byte signature means DEFAULT; a 65-byte one ending in `0x00` is invalid (stops wtxid malleation).
9. SINGLE without a matching output fails.
10. The annex is only an annex when at least 2 items remain; it changes `spend_type` and adds `sha_annex`.
11. CHECKSIGADD witness order is reversed: the first key takes the top item.
12. An empty signature is "no", not an error; a wrong non-empty signature is an error.
13. Never throw from `schnorrVerify`; return `false` (`r ≥ p`, `s ≥ n`, key `≥ p`, not on the curve, infinity, odd R).
14. Milestones 8–10 stay byte-for-byte the same.

## Tests (write first, watch them fail, then implement)
1. Schnorr: all 19 BIP 340 rows (sign byte for byte when a secret key is given; verify result); 100 differential
   samples against noble's `schnorr` in `node_modules/@noble/secp256k1` (already a dev dependency, used by
   `test/oracle.test.ts`): the same signature for the same aux, and verify agrees, also on a tampered one;
   `liftX` failures.
2. Taproot outputs: all 7 BIP 341 `scriptPubKey` cases (leaf hashes in id order, root, tweak, output key,
   scriptPubKey, address, control blocks); `taprootPrivateKey` gives each `tweakedPrivkey`.
3. Signature message: all 7 key-path inputs (`sigMsg`, `sigHash` and the signature, byte for byte); invalid hash
   types and SINGLE without an output throw. Claude's extra vectors use the story's shapes with dummy outpoints.
   The only spent output is 100,000,000 sats with scriptPubKey `5120` ‖ Alice's output key. Each hex is one line:
   ```text
   tx1 = 02000000014bf5122f344554c53bde2ebb8cd2b7e3d1600ad631c385a5d7cce23c7785459a0100000000ffffffff0122ddf505000000001600146db658d6042b8be51cae019bdb2342ec0d84216500000000
   tx1 input 0, key path, DEFAULT:          da2a4276abc52acd48c4d02ad4948cdec3e7f2f869d85cc716d94532becca746
   tx1 input 0, key path, DEFAULT + annex 50aa: 249b76e4985acd63725178db3aef99bc8c06cad88098f937e82c181d0d4b2d8e
   tx1 input 0, key path, 0x83:             28c8a6c8d3f8840a9017cc02733f39c8303f7d3bb5e2dcf7eac8a5673d6277b0
   tx2 = 0200000001dbc1b4c900ffe48d575b5da5c638040125f65db0fe3e24494b76ea986457d9860200000000ffffffff011edcf505000000001600146db658d6042b8be51cae019bdb2342ec0d84216500000000
   tx2 input 0, script path, leaf A hash, DEFAULT: 06b43017980ef8ff061f1cea98878ad4e1f5f7c270f63dba58d7542e5281dac5
   ```
4. Verification: every input of BIP 341's `fullySignedTx` (7 Taproot, 1 P2PKH, 1 P2WPKH); both mainnet transactions,
   every input (one is a real script path); 1 sat more on any input amount fails every Taproot input; each error
   text above at least once, including parity flip, swapped signatures, missing and extra items, an annex, hash
   type `0x04`, an unsupported template and leaf version, P2SH-wrapped v1, and missing `prevouts`.
5. The story: every step and number above, the seven checks, and the tree's reveal facts.
6. Milestones 8–10: `runJourney()`, `runUpgrade()` and `runDifficulty()` still equal their results JSON files.
7. Speed: `runTaproot()` under 5 s in Node; `taprootSteps()` yields during setup; a browser-hash run, like
   `test/sim-difficulty-browser.test.ts`.

## Show it off
- **CLI:** `npm run play -- taproot` prints each step in a few lines: keys, tree, address, each spend's witness
  items and sizes, the size comparison, and each check's reason. No internal flags.
- **New playground experiment "10 · Taproot":**
  - **Start** runs the setup with progress, pulling steps between animation frames, as section 09 does.
  - **The address picture:** Alice's key + tweak → output key → `bcrt1p…`; under it the tree with leaf A ("backup
    key") and leaf B ("Carol + Dave"). For the current spend, mark what is shown, what is only a hash, and what stays
    hidden, in text as well as colour.
  - **Three spend cards:** witness items with their byte sizes, vB, fee, block height and ✓.
  - **Size bars:** P2WPKH 110, key path 99, leaf A 125, leaf B 150 vB, each labelled with its number.
  - **Rule checks:** seven buttons, each showing Core's reason. The row must wrap on a phone.
  - **Accessibility:** update the live region only when the step changes or the setup ends.
  - **Limits:** one short line per step (15 words or fewer); keyboard and reduced motion work; no sideways scroll at
    375 px; playground JS stays under **100 kB gzip**.
- **README:** row 11 ("Taproot: Schnorr signatures, bc1p addresses, key and script paths" — proof: "all 19 BIP 340
  vectors, BIP 341's 7 trees and 7 key-path signatures, two mainnet Taproot spends from block 709,635, full Taproot
  story test"); Status and "Play with it"; the limits below. Update the lines that say Taproot spends and key
  tweaking are unsupported, and replace "No Taproot scripts; only its deployment numbers are tested."

## Not in scope (do not build; list it in the README)
- MuSig2, FROST or any key combining; the key path here is one person's key.
- An unspendable ("NUMS") internal key for script-only outputs.
- A general tapscript interpreter (OP_SUCCESSx, timelocks, hash locks, OP_CODESEPARATOR); only the two templates.
- The validation-weight budget (cannot run out for these templates) and tapscript's other resource limits.
- Accepting unknown leaf versions, unknown witness versions and P2SH-wrapped v1 as anyone-can-spend, as Core does.
- Pay-to-anchor outputs; wallet signing with hash types other than DEFAULT (the verifier supports all seven).
- PSBT fields for Taproot (BIP 371), BIP 86 key derivation and descriptors; batch verification.
- Replaying Taproot's 2021 Speedy Trial activation (milestone 9 already shows BIP 9 voting).
- Everything still listed under milestones 8–10's limits.

## Rules
- Do not edit the fixtures. Change existing code **only** as listed in "Small changes to existing code".
- Files under 400 lines; functions under 50 lines; no `console` in `src/`; no `any`; immutable data.
- New files obey the 110-character limit and are added to `test/style.test.ts`.
- New `src/` code imports hashing only from `src/hash.ts`, so the browser build keeps working.
- Coverage stays at 80% or more **per file**.
- In your report, link files with relative paths only (for example `docs/taproot-results.json`), never a full
  path on this computer.

## When you finish
Run `npm run typecheck`, `npm test`, `npm run coverage` and `npm run playground:build`. Report:
- the files you added or changed;
- the test count, results and coverage;
- the JS bundle size;
- how long `runTaproot()` takes in Node;
- the real numbers: the address; each spend's txid, witness item sizes, weight, vB, fee and block hash; the funding
  transaction's txid and vsize; Bob's comparison vsize and his ECDSA signature length; each check's code and reason;
- confirmation that milestones 8–10's numbers are unchanged;
- anything you were unsure about.

You cannot see the page, so say so. Do not claim something passed unless you ran it.
