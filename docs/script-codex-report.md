Implemented milestone 13: the general Script engine, consensus/relay separation, deterministic HTLC story, CLI, playground stepper and sandbox, documentation and results.

All work stayed inside this folder. No git commands, downloads or package installations were used. I did not write `docs/script-codex-report.md`; its existing empty file remains unchanged.

Validation completed successfully:

| Check | Result |
|---|---|
| `npm run typecheck` | Passed |
| `npm test` | **3,653 passed**, 65 files, 14.34 s |
| `npm run coverage` | Passed all per-file 80% thresholds |
| `npm run playground:build` | Passed |
| `npm run play -- htlc` | Passed |
| Core Script fixtures | **1,284 exact error matches** |
| Seeded flag variations | **17,642 passed**; 2,902 invalid combinations skipped |
| Legacy signature-hash vectors | **500 matched** |
| Core Script cases plus variations | **6.456 s** in the isolated Node test run |
| `runHtlc()` | **775 ms** in the final standalone Node run |
| Playground JavaScript | **256.42 kB raw; 95.02 kB gzip**, below 100 kB |

Overall coverage is **99.19% statements, 98.25% branches, 100% functions and 99.78% lines**. New tests cover the listed interpreter traps, defensive trace copies, tapscript budget and code-separator signing, the complete story, both required traces and browser-hash execution.

I cannot see the page and did not test it in a browser. Rendering at 375 px, keyboard interaction and reduced-motion behavior remain unverified.

Added **38 files**:

- [src/interpreter/](../src/interpreter/): `asm.ts`, `checker.ts`, `control-ops.ts`, `encoding.ts`, `errors.ts`, `eval.ts`, `flags.ts`, `number.ts`, `numeric-ops.ts`, `opcodes.ts`, `script-code.ts`, `signature-ops.ts`, `stack-ops.ts`, `state.ts`, `verify.ts`, `witness.ts`.
- [src/htlc.ts](../src/htlc.ts), [src/hashes/sha1.ts](../src/hashes/sha1.ts).
- [src/sim/](../src/sim/): `htlc-data.ts`, `htlc-plan.ts`, `htlc-results.ts`, `htlc-spend.ts`, `htlc-story.ts`, `htlc-trace.ts`.
- [test/](../test/): `htlc-browser.test.ts`, `htlc-story.test.ts`, `script-core.test.ts`, `script-fixtures.ts`, `script-tables.test.ts`, `script-traps.test.ts`, `script-units.test.ts`.
- [scripts/htlc.ts](../scripts/htlc.ts), [docs/htlc-results.json](../docs/htlc-results.json), [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).
- [playground/ui/](../playground/ui/): `htlc.ts`, `htlc.css`, `script-stepper.ts`, `script-sandbox.ts`.

Changed **19 existing files**:

- [README.md](../README.md).
- [src/](../src/): `hash.ts`, `index.ts`, `sighash.ts`, `verify-input.ts`, `verify-taproot.ts`.
- [src/sim/](../src/sim/): `validate.ts`, `mempool.ts`.
- [test/](../test/): `verify-input.test.ts`, `segwit-errors.test.ts`, `segwit-templates.test.ts`, `segwit.test.ts`, `taproot-errors.test.ts`, `timelock-tapscript.test.ts`, `sim-upgrade-rules.test.ts`, `style.test.ts`.
- [scripts/play.ts](../scripts/play.ts), [playground/main.ts](../playground/main.ts), [playground/node-crypto-browser.ts](../playground/node-crypto-browser.ts).

No source files were removed. The fixed-shape verifier implementations were replaced; `verifyTaproot` remains as a compatibility entry point. Generated builds, audit helpers and validation logs are under `.play/`, `coverage/` and `dist/`. The externally maintained `docs/script-codex-log.txt` also grew during the run.

All measured story values match the supplied fixture. These are the nine mined payments; IDs P1–P9 are shorthand for subsequent tables.

| ID | Payment | Full txid | vB | WU | Fee, sats | sat/vB |
|---|---|---|---:|---:|---:|---:|
| P1 | Funding | `e2b8e665d0716b5dfc704e92382772664c57c067f1fc011d54256dec79cf1d94` | 234 | 933 | 2,340 | 10.00 |
| P2 | Alice locks AB1 | `7339233b17615408a54324ce5825d2356973708fec9206a1c01a71012f3b7275` | 153 | 609 | 1,600 | 10.46 |
| P3 | Bob locks BC1 | `e9e7179373acad48512fb81fb46d7a2311998999e3a775979c3ebb79d5e538af` | 153 | 609 | 1,600 | 10.46 |
| P4 | Carol claims BC1 | `02a9bea595b0f9f403e643fa2714d8dcddb92ff8d8d3b467311407e53f4b3612` | 141 | 563 | 1,500 | 10.64 |
| P5 | Bob claims AB1 | `2f78febef233026cc3d4db5e39bc2c1aea13e92ab48a0dddf19cfbad47835274` | 141 | 564 | 1,500 | 10.64 |
| P6 | Alice locks AB2 | `90d1a99d5bf0c42a754ad35ba36e7edf00c7e7bb4d5804c9bbe06cf017d0da00` | 153 | 609 | 1,600 | 10.46 |
| P7 | Bob locks BC2 | `caaf9a7796be258dcacacc63688fb09b9caec5c71504e65828af86f3466ec66c` | 153 | 609 | 1,600 | 10.46 |
| P8 | Bob refunds BC2 | `a2ee762ae49e24852cdd8d5eaeab662ce2f0a3a572ce2389a86495037362d519` | 133 | 529 | 1,500 | 11.28 |
| P9 | Alice refunds AB2 | `2c8b6b85e0bcc315c0b0fdced3d3588a2c1d294e1f86844b1d44f9fa4135ae1e` | 133 | 530 | 1,500 | 11.28 |

Additional transaction IDs used by the disposable tries:

| ID | Transaction | Full txid | vB | WU | Fee, sats |
|---|---|---|---:|---:|---:|
| T1 | Refund with lock time 103 | `a9199d8273d1aab265c9b2bb644584a6b068612db8be6db183741ab689fb7490` | 133 | 530 | 1,500 |
| T2 | Refund with lock time 112 | `a7569c64291dff9286ca7f7759691c25040aed5c21adbfbf6d5b7caef559436a` | 133 | 530 | 1,500 |
| T3 | Mallory’s claim | `7266192cb0cd3c1ac4278580303f4350d4b2521ef3bdb6150e499ed8bd41a497` | 141 | 563 | 5,000 |
| T4 | Carol’s late BC2 claim | `94424af30ffe3310eaf905e376395a12e93f0bfbb9e47db2f89193b06db43206` | 141 | 563 | 1,500 |
| T5 | Alice’s refund with lock time 112 | `047261917e9bcdae22e46bcc91ea487a7186046e2e783d58dc38b3961441fed9` | 133 | 529 | 1,500 |
| T6 | Alice’s final-sequence refund | `24b6c5bd9b98f31e01f21425aab7ca975b17db0d5a711ea0a18048e75ca45f26` | 133 | 530 | 1,500 |

The wrong-secret, flag-2 and miner-flag-2 tries retain P4’s **141 vB / 563 WU / 1,500-sat fee**. The extra-item try also retains P4’s txid, but measures **142 vB / 565 WU / 1,500 sats**. Witness mutations change wtxid; the miner try reuses the flag-2 witness.

Every block includes the miner’s coinbase:

| Height | Additional contents | Fees, sats |
|---:|---|---:|
| 1–100 | None, in every setup block | 0 |
| 101 | P1 — funding | 2,340 |
| 102 | P2 — AB1 lock | 1,600 |
| 103 | P3 — BC1 lock | 1,600 |
| 104 | P4 — Carol reveals secret | 1,500 |
| 105 | P5 — Bob uses block 104’s secret | 1,500 |
| 106 | P6 — AB2 lock | 1,600 |
| 107 | P7 — BC2 lock | 1,600 |
| 108 | None | 0 |
| 109 | None | 0 |
| 110 | None | 0 |
| 111 | None | 0 |
| 112 | P8 — Bob refunds | 1,500 |
| 113 | None | 0 |
| 114 | None | 0 |
| 115 | None | 0 |
| 116 | None | 0 |
| 117 | P9 — Alice refunds | 1,500 |

All four HTLC scripts are exactly **90 bytes**:

| HTLC | Address | Amount, sats | Expiry | First refund block |
|---|---|---:|---:|---:|
| AB1 | `bcrt1qrkd5gc6shsyph3r6rus8r0fk5t0rxp7haqhagy52lze6rp7yfnkqcayt3j` | 100,000 | 120 | 121 |
| BC1 | `bcrt1q5ddnzw3r85gfx2sdr8dgmvsh76hacs4s0c73tmvxqg5567p475ussdwwta` | 99,000 | 112 | 113 |
| AB2 | `bcrt1quu5k4hl298vx0ax8snnkwjtmg9lqmhxdwlcr76wn34klx2kq73tsm0pmrw` | 50,000 | 116 | 117 |
| BC2 | `bcrt1qsrsmq3dwr7z9tx2yp9pgzzpxcrss529kz9kcs060snzgv68nxdqs83wf0p` | 49,500 | 111 | 112 |

For the try table, these are the exact reasons associated with each code:

| Code | Exact reason |
|---|---|
| `script-verify-failed` | `Input 0 failed script verification.` |
| `non-mandatory-script-verify-flag` | `Input 0 breaks a relay rule, not a consensus rule.` |
| `non-final` | `The absolute lock has not passed for the next block.` |
| `accepted` | `Accepted on a disposable snapshot.` |
| `bad-txns-inputs-missingorspent` | `An input coin is missing or spent.` |

Every try returned the following code and detail; “—” means `null`:

| Try | Tip | Transaction | Code | Exact detail |
|---|---:|---|---|---|
| Wrong secret | 103 | P4 | `script-verify-failed` | `Script failed an OP_EQUALVERIFY operation` |
| Refund now (lock time 103) | 103 | T1 | `script-verify-failed` | `Locktime requirement not satisfied` |
| Refund dated 112 | 103 | T2 | `non-final` | — |
| Branch flag 2 instead of 1 | 103 | P4 | `non-mandatory-script-verify-flag` | `OP_IF/NOTIF argument must be minimal` |
| A miner mines the flag-2 claim | 103 | P4 | `accepted` | — |
| One extra witness item | 103 | P4, larger witness | `script-verify-failed` | `Stack size must be exactly one after execution` |
| Mallory copies the secret, pays 5,000 sats | 103 | T3 | `script-verify-failed` | `Script failed an OP_EQUALVERIFY operation` |
| Refund dated 111, one block early | 110 | P8 | `non-final` | — |
| Carol claims late, before Bob refunds | 111 | T4 | `accepted` | — |
| Carol claims after the refund | 112 | T4 | `bad-txns-inputs-missingorspent` | — |
| Alice refunds now (lock time 112) | 112 | T5 | `script-verify-failed` | `Locktime requirement not satisfied` |
| Alice uses a final sequence | 112 | T6 | `script-verify-failed` | `Locktime requirement not satisfied` |

The final height is **117**, with tip hash:

`0048949eec7a782ddd79d608159126488b6aa9642419a3ae6af9c32714819955`

Final balances are **Alice 295,300; Bob 394,800; Carol 97,500; Mallory 0 sats**.

Both required traces match the fixture:

| Trace | Steps | Skipped indices, zero-based | Stack sizes after each step | Final stack |
|---|---:|---|---|---|
| Carol’s claim | 17 | `8,9,10,11,12,13,14` | `3,3,4,2,3,3,4,4,4,4,4,4,4,4,4,2,1` | `[01]` |
| Bob’s refund | 17 | `1,2,3,4,5,6,7` | `2,2,2,2,2,2,2,2,3,3,2,3,3,4,4,2,1` | `[01]` |

The complete scripts, secrets, addresses, output values, witness sizes and traces are saved in [docs/htlc-results.json](../docs/htlc-results.json). Long hexadecimal values use consecutive chunks to satisfy the line limit.

Every changed old assertion is accounted for below. Here, **false-top** means the exact Core text `Script evaluated without error but finished with a false/empty top stack element`.

- **[verify-input.test.ts](../test/verify-input.test.ts):** changed-output and signed-field mutations: `Invalid signature` → false-top. Changed hash-type bytes `0,2,3,0x81`: unsupported `SIGHASH_ALL` → false-top because the existing signature no longer matches. Wrong key: `hash160` → `Script failed an OP_EQUALVERIFY operation`. Legacy separator rejection → equality with the separator removed. Legacy NONE rejection → a valid digest different from ALL. OP_TRUE output: unsupported → consensus-valid, relay `CLEANSTACK` with the retained unlocking stack. Malformed SEC1 key: unsupported/SEC1 error → false-top.

- **[segwit-errors.test.ts](../test/segwit-errors.test.ts):** swapped witness and modified witness script: `sha256` → `Witness program hash mismatch`. Empty witness: missing-witness message → `Witness program was passed an empty witness`. Reversed multisig signatures: signature/order message → false-top. Missing multisig signature: signature message → `Operation not valid with the current stack size`. Wrong redeem script: redeem-script message → false-top. Extra/noncanonical wrapped scriptSig: “exactly one” → `Witness requires only-redeemscript scriptSig`. Witness on legacy outputs: unexpected-witness message → `Witness provided for non-witness script`. Both wrong P2WPKH keys: compressed/hash160 messages → `OP_EQUALVERIFY`, since their key hashes fail first. One-item P2WPKH witness: stack message → witness-program mismatch. Empty P2WPKH signature: missing-signature message → false-top. Reversed legacy multisig signatures → false-top; missing legacy multisig signature → invalid stack size.

- **[segwit.test.ts](../test/segwit.test.ts):** incorrect spent amount: signature-message regex → exact false-top. Legacy amount independence remains unchanged.

- **[segwit-templates.test.ts](../test/segwit-templates.test.ts):** hash types `0,4,0x80,0x84,0x101`: throw → return 32-byte digests. Original zero-filled unknown/v0 programs: unsupported-version/length errors → false-top, preserving Core’s earlier truth check. Added nonzero equivalents verify unknown-version consensus acceptance/relay discouragement and invalid-v0-length rejection. P2WSH OP_TRUE with an extra witness item: unsupported template → `CLEANSTACK`. Uncompressed P2WSH with the original stale signature: compressed-key rejection → false-top. A correctly re-signed equivalent now passes block rules and fails relay with `Using non-compressed keys in segwit`. P2SH OP_TRUE: unsupported template → passes both flag sets.

- **[taproot-errors.test.ts](../test/taproot-errors.test.ts):** unknown leaf version: unsupported → block-valid, relay `Taproot version reserved for soft-fork upgrades`. Previously unsupported leaves now execute: OP_TRUE passes both flag sets; CHECKMULTISIG fails with its tapscript-specific error; the `ba509c` case succeeds through OP_SUCCESS under block flags and fails relay; `ba539c`, `ba529d`, and `ac529c` fail with invalid stack size; the 33-byte push consuming the trailing CHECKSIG byte passes both flag sets. Wrapped v1: unsupported → block-valid, relay witness-version discouragement. Original zero-filled v1/31 and v2/32 programs: unsupported version → false-top under both flag sets; added nonzero versions pass consensus and fail relay.

- **[timelock-tapscript.test.ts](../test/timelock-tapscript.test.ts):** nonminimal `0106` and `4c0106` pushes: unsupported template → block-valid, relay `Data push larger than necessary`. Original `027d00` CSV case: unsupported template → `Locktime requirement not satisfied`, retaining sequence 6 versus required 125. Added a satisfied CLTV equivalent that passes blocks but fails relay numeric minimality. Six-byte number and NOP-before-CSV cases: unsupported template → `Script number overflowed or is non-minimally encoded`. Negative-lock and existing signature assertions remain unchanged.

- **[sim-upgrade-rules.test.ts](../test/sim-upgrade-rules.test.ts):** before SegWit, native scriptSig OP_0, nonminimal wrapped push and extra OP_0 before the redeem script: false → true. Added relay checks: the nonminimal push fails `MINIMALDATA`; the other two remain valid because preactivation relay omits `CLEANSTACK`. Added activated checks yielding native/wrapped witness-malleability errors. Wrong redeem hash remains rejected.

- **[style.test.ts](../test/style.test.ts):** expanded the existing line-length assertion to cover the new interpreter, HTLC, documentation and test files. Its file list moved outside the callback to keep functions under 50 lines.

`test/sim-taproot.test.ts` required no changes.

SHA-256 comparisons confirm these five files remain **byte-identical** to their starting copies, and their existing tests pass:

- [docs/simulation-results.json](../docs/simulation-results.json)
- [docs/upgrade-results.json](../docs/upgrade-results.json)
- [docs/difficulty-results.json](../docs/difficulty-results.json)
- [docs/taproot-results.json](../docs/taproot-results.json)
- [docs/timelock-results.json](../docs/timelock-results.json)

All **23 fixture/reference files** also remain byte-identical. Bitcoin Core’s license text in [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) matches `.core-ref/COPYING` exactly. The file/function-size audit found no violations in the added or changed code; the line-limit test passes.

There are three implementation qualifications:

- I expanded the suggested module layout to keep functions and files small. I also changed `src/hash.ts` and `playground/node-crypto-browser.ts` beyond the explicit existing-file list: OP_SHA1 needed browser support, and interpreter hashing stays behind `hash.ts`.
- Failure traces show the **last committed immutable stack state** and failing opcode. They do not reproduce Core’s incidental partially mutated stacks after an instruction throws. Successful traces match the supplied fixture exactly.
- No consensus/error mismatch was found in the required vectors. The documented exclusions remain: sigop accounting, caches, parallel checks, additional non-interpreter policy, historical activation replay and Lightning itself. The simulator deliberately retains the requested v28/v29 rejection-code pair rather than Core v30+’s merged code.