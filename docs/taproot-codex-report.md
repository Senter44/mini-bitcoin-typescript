Milestone 11: Taproot implementation report (2026-12-11).

Implemented Schnorr signatures, Taproot outputs and spending, the deterministic story, CLI and experiment 10.
All work stayed inside this folder. No network, package installs or git commands were used.

**Verification**

- `npm run typecheck`: passed.
- `npm test -- --maxWorkers=2`: 1,705 tests passed across 50 files (72.93 seconds).
- `npm run coverage -- --maxWorkers=2`: 1,705 tests passed; every per-file 80% threshold passed.
- Coverage: statements 99.37%; branches 98.56%; functions 100%; lines 99.74%.
- `npm run playground:build`: passed; JS 205.21 kB, 79.87 kB gzip (Vite), below 100 kB.
- `npm run play -- taproot`: passed, including all seven rejection reasons.
- Browser-hash replay: passed, with the complete final result equal to the Node result.
- New/changed TypeScript checked for files under 400 lines, functions under 50, no any, no src console.
- Style test enforces 110-character lines on the new source, UI, test and results files.
- Standalone `runTaproot()`: 2662.55 ms on Node v24.16.0.
- 109 generator yields, including one after each of the 100 setup blocks; 10 named milestones.

The initial unrestricted `npm test` run failed only two timing assertions under parallel CPU load:
Taproot took 7.87 seconds and the existing upgrade story took 5.24 seconds (both have 5-second limits).
Both full tests and coverage passed with two workers. No timing assertion or existing test was weakened.

**Measured story results**

Regtest address: `bcrt1pgtzqh6f2yu3m4tm83es9qevvch00vqyd5nh2jkw6jle8zn2x306sx9f0mr`
Mainnet address for the same output key: `bc1pgtzqh6f2yu3m4tm83es9qevvch00vqyd5nh2jkw6jle8zn2x306su54x5k`

| Spend | Witness item bytes | Witness bytes | Weight | vB | Fee (sat) | Bob receives (sat) |
|---|---|---|---|---|---|---|
| key-path | 64 | 66 | 396 | 99 | 990 | 99999010 |
| backup-leaf | 64, 34, 65 | 167 | 497 | 125 | 1250 | 99998750 |
| two-keys-leaf | 64, 64, 70, 65 | 268 | 598 | 150 | 1500 | 99998500 |

Witness byte totals include counts and lengths; the separate marker/flag adds two bytes.

Funding transaction: `66106a899be472a9a861f3bd0c09cbc7e9d5c75cce585e2c964f0c09e9ebede9`
Funding: 239 vB, 954 WU, witness [72, 33], fee 2,390 sat, change 4,699,997,610 sat.
Block 101: `0064b0c44d231e92147d0d04103e10ec8d9503f22d6812c4d583e34304daead1`

key-path:
- txid: `d315fdef245f3a10a670962362143446c3712912d3f124b050d5392690182438`
- Block 102: `00ea7fcd051b0e0bd6b1aca8a6ffa81f2cbdf786024f2ad3b7ebf07141195ffd`
- Reveals: One signature; nobody learns that a tree exists.

backup-leaf:
- txid: `8d3ae56996e004f1667c071ed867b29dec01fc28860a8e26b072c1fc0a912129`
- Block 103: `00686d7f1190cd193b6bff195a76132e93999e796b52e1785d55b068bfc7ff73`
- Reveals: Backup script, Alice's internal key, and only the hash of Carol + Dave's leaf.

two-keys-leaf:
- txid: `324cbf945a073a2c4a19fab72ab3e842d2294ae4ab6aa7315da59d23e4b62eeb`
- Block 104: `00d47cd06ba4104b1cc750f914f4b3032b1a4e4321e31bd8fb106bb20ee3e757`
- Reveals: Carol + Dave's script, Alice's internal key, and only the hash of the backup leaf.

Bob comparison: 110 vB, 438 WU, 108 witness bytes; signature item 72 bytes (71-byte DER + hash type).
Comparison txid: `2ced95c4c2657f6ac091342ad27d6896c6bd37ad7f244cbd9d729c821c9b93d7`
Bob signs a payment to the miner but never submits it; the brief did not specify its recipient.

**Seven checks**

Every check returned `script-verify-failed`; every probe left the post-block-101 node unchanged.

1. Flip the signature last bit:
   `Invalid Schnorr signature`
2. Sign the wrong amount:
   `Invalid Schnorr signature`
3. Use an ECDSA signature:
   `Invalid Schnorr signature size`
4. Append DEFAULT byte:
   `Invalid Schnorr signature hash type`
5. Invent a Bob leaf:
   `Witness program hash mismatch`
6. Omit Dave signature:
   `Script evaluated without error but finished with a false/empty top stack element`
7. Cut the control block:
   `Invalid Taproot control block size`

**Preservation and limits**

Milestones 8, 9 and 10 still match their recorded JSON results: payments, hashes, nodes and rule outcomes.
Their JSON files and the supplied Taproot fixture retain the exact pre-work SHA-256 hashes:

- simulation-results.json: `2717B2BE3F6347C263FF6D950CA80C12229C01E8139B7D13FF644EA00194C418`
- upgrade-results.json: `484F92120A6D00C1BEDC24CA84B4154C598AA0298035509776B85530800E5BBB`
- difficulty-results.json: `B9B121C456C184B9D03DEE391874181AA4EFFAE6400E5D1DEC0D98E78C7BA826`
- test/fixtures/taproot.json: `F0126A091FB3801838C49584AB25483C1C68B27926BE1E56DDBC32954F7D1473`

All 19 BIP 340 vectors and 100 noble differential samples pass; all seven BIP 341 trees and
seven key-path signatures match byte for byte. All nine inputs of the signed BIP 341 transaction
and all inputs of both mainnet transactions verify, including the real script path.

Clarification: ANYONECANPAY intentionally commits only to its own input; the blanket claim that
changing any amount breaks every signature applies to non-ANYONECANPAY signatures, including both
mainnet fixtures and all story payments. Tests explicitly preserve this distinction.

I cannot see the page. No visual browser, 375-pixel layout, actual keyboard or screen-reader test was run.
Native buttons, wrapping CSS and a static reduced-motion presentation are implemented; visual QA remains.
No other algorithmic uncertainty remains from the supplied brief. README lists all requested exclusions.

**Files added**

- [src/schnorr.ts](../src/schnorr.ts)
- [src/taproot.ts](../src/taproot.ts)
- [src/verify-taproot.ts](../src/verify-taproot.ts)
- [src/sim/taproot-wallet.ts](../src/sim/taproot-wallet.ts)
- [src/sim/taproot-story.ts](../src/sim/taproot-story.ts)
- [src/sim/taproot-data.ts](../src/sim/taproot-data.ts)
- [src/sim/taproot-checks.ts](../src/sim/taproot-checks.ts)
- [scripts/taproot.ts](../scripts/taproot.ts)
- [playground/ui/taproot.ts](../playground/ui/taproot.ts)
- [playground/ui/taproot.css](../playground/ui/taproot.css)
- [test/taproot-fixtures.ts](../test/taproot-fixtures.ts)
- [test/taproot-schnorr.test.ts](../test/taproot-schnorr.test.ts)
- [test/taproot-vectors.test.ts](../test/taproot-vectors.test.ts)
- [test/taproot-sighash.test.ts](../test/taproot-sighash.test.ts)
- [test/taproot-errors.test.ts](../test/taproot-errors.test.ts)
- [test/taproot-edges.test.ts](../test/taproot-edges.test.ts)
- [test/sim-taproot.test.ts](../test/sim-taproot.test.ts)
- [test/sim-taproot-wallet.test.ts](../test/sim-taproot-wallet.test.ts)
- [test/sim-taproot-browser.test.ts](../test/sim-taproot-browser.test.ts)
- [test/sim-taproot-regression.test.ts](../test/sim-taproot-regression.test.ts)
- [test/sim-taproot-failures.test.ts](../test/sim-taproot-failures.test.ts)
- [docs/taproot-results.json](taproot-results.json)
- [docs/taproot-codex-report.md](taproot-codex-report.md)

**Existing files changed**

- [src/sighash.ts](../src/sighash.ts)
- [src/address.ts](../src/address.ts)
- [src/script.ts](../src/script.ts)
- [src/verify-input.ts](../src/verify-input.ts)
- [src/sim/validate.ts](../src/sim/validate.ts)
- [src/sim/mempool.ts](../src/sim/mempool.ts)
- [src/index.ts](../src/index.ts)
- [scripts/play.ts](../scripts/play.ts)
- [playground/main.ts](../playground/main.ts)
- [test/style.test.ts](../test/style.test.ts)
- [README.md](../README.md)

Generated build, coverage and CLI/test logs are under `dist/`, `coverage/` and `.play/`.
Detailed machine-readable story results: [taproot-results.json](taproot-results.json).

