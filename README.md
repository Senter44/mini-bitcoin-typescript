# 04 · Mini Bitcoin in TypeScript

**One line:** parse real Bitcoin blocks and verify real transactions' signatures with *your own* elliptic-curve code.

## Why it fits you
- Three interests in one repo: crypto (Cryp-space), ECC math (the bitcoin-ecc series), backend engineering.
- Best match for the **fintech** job track: interviewers can ask about it for an hour.
- Learning, not investing — fits your rule of no investment plan.

## Builds on
- `learning-workspace/docs/bitcoin-ecc/` — 02-curve, 03-point-addition, 04-private-to-public, 06-signatures, 11-mining-difficulty
- `Cryp-space/` — data-pipeline habits (tests, provenance); market context only

## Milestones
| # | Milestone | Proof it works |
|---|---|---|
| 1 | secp256k1 point math with BigInt | Test vectors: known private key → known public key |
| 2 | ECDSA sign + verify | Verify a signature from a published test vector |
| 3 | Parse raw block + transaction bytes | Re-hash the genesis block header → its known hash |
| 4 | Verify a real legacy (P2PKH) transaction input | Signature check passes on a real mainnet transaction |
| 5 | Proof-of-work check | Header hash ≤ target from the difficulty bits |
| 6 | Addresses, WIF and offline playground | Core's 70 valid/70 invalid key vectors, BIP 173/350, mainnet outputs |

## Finish line
Public repo, milestones 1–5 green in CI, README with a diagram of "bytes → transaction → signature check",
links to your bitcoin-ecc pages for the math.

## First steps
1. New repo, TypeScript + Vitest. Write the secp256k1 test vectors first.
2. Implement field math and point addition; then scalar multiplication.
3. Only then move to bytes and real transactions.

## Risks
- Hand-written crypto is for learning only — say so in the README, never use it for real keys.
- Transaction signature hashing is the tricky part; budget extra time for milestone 4.

## Status

Milestones 1-6 are implemented: Base58Check addresses, WIF private-key formats,
and Bech32/Bech32m witness addresses now join the offline playground.
The offline browser lab explores keys, signatures, addresses,
transaction tampering, block headers, merkle trees, and toy mining using the real
library with handwritten SHA-256, RIPEMD-160, and HMAC-SHA256 browser adapters.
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
against the test-only noble library. All fixture signatures work with the strict
DER decoder; no historic lax decoder is needed. High-s signatures remain valid.

This educational implementation is not constant-time and must not be used with
real keys. It is not a full consensus validator: input verification checks a
supplied previous transaction, not whether its output is unspent. SegWit,
general script execution, OP_CODESEPARATOR, and hash types other than SIGHASH_ALL
are explicitly unsupported for transactions. Witness address encoding/decoding
supports versions 0-16; Taproot key tweaking is not implemented.
Block parsing checks syntax and complete consumption;
callers separately compare the computed merkle root and call `checkProofOfWork`.
The proof-of-work check does not verify the chain's expected difficulty or retargets.

## Play with it

```text
npm run playground                  # open the playground at the printed local URL
npm run playground:build            # offline-ready assets in dist/playground; serve with a static HTTP host
npm run play                        # the whole tour
npm run play -- keys my secret words
npm run play -- sign gm from Bangkok
npm run play -- genesis             # block 0 and its newspaper headline
npm run play -- tx 1                # Satoshi -> Hal Finney: verify, then try to forge it
npm run play -- mine 20             # mine a toy block; each extra zero bit doubles the time
npm run repl                        # a Node prompt with every function loaded
```

In the REPL, try `tour()`, `mine(18)`, `showKeys('any words')`, or the library directly:
`verify(sign(sha256(text('hi')), 7n), sha256(text('hi')), publicKeyFromPrivate(7n))`.
Keys made from words are a toy: never use this code with a real key or real money.

The Keys panel and `play keys` show compressed/uncompressed P2PKH addresses,
P2WPKH and compressed WIF. Experiment 06, **Read an address**, decodes the network,
type, witness version, hash/program, scriptPubKey and checksum; use the four presets
or change a character to catch a typo. Legacy testnet/regtest prefixes are shared,
so the reader reports both. The CLI and transaction byte viewer label historic P2PK
outputs as having no address, with the key's P2PKH form shown as an explorer convention.

## How it works

```text
raw tx bytes --> transaction + previous output's script
                            |
                            v
                 SIGHASH_ALL serialization --> hash256 --> ECDSA verify
                                                            ^
                                               DER signature + SEC1 key

block bytes --> 80-byte header --> hash256 --> hash <= target(bits)?
         |
         +--> transactions --> raw tx hashes --> merkle root == header root?
```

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

For the math, see [private key to public key](../../learning-workspace/docs/bitcoin-ecc/04-private-to-public.html),
[ECDSA signatures](../../learning-workspace/docs/bitcoin-ecc/06-signatures.html),
and [mining difficulty](../../learning-workspace/docs/bitcoin-ecc/11-mining-difficulty.html).
