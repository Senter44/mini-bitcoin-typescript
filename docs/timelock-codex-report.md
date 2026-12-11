Implemented milestone 12. All specified story numbers match. Fixtures were untouched; no Git commands, package installs, or network access were used. I did not write `docs/timelock-codex-report.md`.

**Validation**

| Check | Result |
|---|---|
| `npm run typecheck` | Passed |
| `npm test` | **1,814 tests passed**, 58 files |
| `npm run coverage` | Passed every file’s 80% thresholds |
| Coverage: statements / branches / functions / lines | **99.38% / 98.47% / 100% / 99.77%** |
| `npm run playground:build` | Passed |
| JavaScript bundle | **223.38 kB; 85.35 kB gzip**, below 100 kB |
| `npm run play -- timelocks` | Passed |
| `runTimelocks()` in Node | **755.79 ms** |
| Generator | 109 snapshots: 100 setup yields and nine story steps |
| Browser-hash test | Reproduced all recorded results |
| Milestones 8–11 | Recorded numbers remain unchanged |

The initial tests failed before implementation, as required. Tests now cover all 59 Core vectors, all 29 real-block transactions, replacement boundaries and diagrams, multiple conflicts, branch-specific MTP, block enforcement, script error ordering, and reorg rebuilding.

**Files added**

- [src/timelock.ts](../src/timelock.ts)
- [src/sim/replacement.ts](../src/sim/replacement.ts)
- [src/sim/timelock-data.ts](../src/sim/timelock-data.ts)
- [src/sim/timelock-story.ts](../src/sim/timelock-story.ts)
- [src/sim/timelock-tries.ts](../src/sim/timelock-tries.ts)
- [scripts/timelocks.ts](../scripts/timelocks.ts)
- [playground/ui/timelocks.ts](../playground/ui/timelocks.ts)
- [playground/ui/timelocks.css](../playground/ui/timelocks.css)
- [test/timelock-rules.test.ts](../test/timelock-rules.test.ts)
- [test/timelock-replacement.test.ts](../test/timelock-replacement.test.ts)
- [test/timelock-tapscript.test.ts](../test/timelock-tapscript.test.ts)
- [test/sim-timelock.test.ts](../test/sim-timelock.test.ts)
- [test/sim-timelock-policy.test.ts](../test/sim-timelock-policy.test.ts)
- [test/sim-timelock-edges.test.ts](../test/sim-timelock-edges.test.ts)
- [test/sim-timelock-browser.test.ts](../test/sim-timelock-browser.test.ts)
- [test/sim-timelock-results.ts](../test/sim-timelock-results.ts)
- [docs/timelock-results.json](timelock-results.json)

**Files changed**

[README.md](../README.md), [src/index.ts](../src/index.ts), [src/verify-taproot.ts](../src/verify-taproot.ts), [src/sim/clock.ts](../src/sim/clock.ts), [src/sim/mempool.ts](../src/sim/mempool.ts), [src/sim/chain.ts](../src/sim/chain.ts), [src/sim/validate.ts](../src/sim/validate.ts), [src/sim/wallet.ts](../src/sim/wallet.ts), [src/sim/taproot-wallet.ts](../src/sim/taproot-wallet.ts), [scripts/play.ts](../scripts/play.ts), [playground/main.ts](../playground/main.ts), [test/sim-network.test.ts](../test/sim-network.test.ts), and [test/style.test.ts](../test/style.test.ts).

Build commands also refreshed generated `.play/`, `dist/playground/`, and `coverage/` outputs.

**Measured transactions**

Fees are satoshis; weight is WU.

| Payment | txid | vB | Weight | Fee |
|---|---|---:|---:|---:|
| Funding | `9c17b64e74820bd6667f7585efebe16608f16a9d8febd9f924263a37655a22f7` | 451 | 1802 | 4510 |
| Alice A | `925530d221c441aa429f25c1e55e3cabcbc9a28da26e2b012ee8a0ca12af82a9` | 141 | 561 | 705 |
| Crowd 1 | `457137879a23f1ae63ea4e9b8cf9fffb31a223b6df93b2cb90727af7c785381c` | 141 | 562 | 2820 |
| Crowd 2 | `77194d63ade01acbee09ef65fe3326a7c8b6882c39fc024ff88c4bcc2c0d8d34` | 141 | 562 | 2820 |
| Crowd 3 | `3d0a6aeb92b1aa9be04e2cb848e818a20113db35dec3add4bee56eed2ead3255` | 141 | 562 | 2820 |
| Crowd 4 | `10cb00da365bf43018dab482d7d653175e91daa160dd2fc8d9b72fe06b2f5907` | 141 | 562 | 2820 |
| Crowd 5 | `894aa328e76bf6b3fe1393aaf86bda602c06013f78f5ba11b15a5369cdc1ae7a` | 141 | 561 | 2820 |
| Crowd 6 | `e5d84d3e79d456d9cdc6d094e5f86a73738bd0e860662df1733a510de2fd5013` | 141 | 561 | 2820 |
| Alice B | `4fbba09142d9dfc0de8b871a3dddaf1465af72f98db88b9149fa218df213994d` | 141 | 561 | 3525 |
| Post-dated P | `8ee0bee1cbce0bb94b6d6e20121f97945fdd0112c41fc87179b4d966a01660c1` | 141 | 561 | 1410 |
| Date Q | `37f3368cc046d3692def79162bad7aec20d3d98c1921ba4c5e0a5957f9b90c3a` | 141 | 561 | 1410 |
| Vault funding | `c18ffd5d119a8cdc206edc8a7b60da3796b707e831948d65a2590bfb65216420` | 196 | 781 | 1960 |
| Backup | `91c282a15e5b4848826b708253b2e381433fb5fc7e6df5452d5fc1ecc3e068e7` | 125 | 500 | 1250 |
| Heir | `545e27bc2ffc46de91d252428ad2c7bf1b1a47b934b5dbbee42c14ef92afe93a` | 126 | 501 | 1260 |

The three rejected bump candidates measured:

| Candidate | txid | vB | Weight | Fee |
|---|---|---:|---:|---:|
| Same fee; Bob receives one more sat | `795b9e4149f83c15694b207fb607cdb3c4a2c1a9dd50100c7345c8ae70a5975c` | 141 | 561 | 705 |
| Extra 100 sats | `775174ad995eddb462950f1d7717c5abd1c02526b8ece865ac0162d1af2ceee1` | 141 | 562 | 805 |
| Adds c2 | `4ccd53a1ab13f57cfde03741566d155670cc841175e28d9cb2062021d0c2d6cc` | 209 | 833 | 950 |

The 950-sat candidate is **4.55 sat/vB** and fails the weight-based fee diagram despite passing the total and incremental fee checks. Every probe’s txid, size, weight, and fee—including altered lock/signature variants—is recorded in [docs/timelock-results.json](timelock-results.json).

Vault address:

`bcrt1p2j7fz9cu0npqy4hqyjr76cpq395dhkkrgkqz2hy9yrja3sztwd8qr2gey6`

Vault outputs are **250,000; 250,000; 98,040** sats. Backup witness lengths are **64, 37, 65** bytes; heir witness lengths are **64, 38, 65** bytes.

**Block contents**

Every block includes the miner’s coinbase.

| Block(s) | Additional payments | Block weight |
|---|---|---:|
| 1–100 | None | Recorded individually in results |
| 101 | Funding | 2706 |
| 102 | Crowd 5, crowd 6, crowd 1 | **2588** |
| 103 | Alice B, crowd 2, crowd 3 | 2589 |
| 104 | Crowd 4 | 1466 |
| 105–107 | None | 904 each |
| 108 | P | 1465 |
| 109–114 | None | 904 each |
| 115 | Q | 1465 |
| 116 | Vault funding | 1685 |
| 117–121 | None | 904 each |
| 122 | Backup | 1404 |
| 123–125 | None | 904 each |
| 126 | Heir | 1405 |

After block 102, A waits with crowd 2–4. B replaces A; the mempool becomes empty at block 104. The story ends at **126**.

For Q, **T = 1,767,290,400**. Tip 108’s MTP is **1,767,287,400**; tip 113’s MTP equals T and still rejects Q; tip 114’s MTP is **T + 600**, allowing block 115.

**Every story try**

The following table uses these exact reason texts:

| Result | Code | Reason | Detail |
|---|---|---|---|
| Increment too small | `insufficient fee` | Extra fee is below one sat per replacement vB. | null |
| Fee below replacement | `insufficient fee` | Replacement fee is below replaced fees. | null |
| Diagram fails | `replacement-failed` | insufficient feerate: does not improve feerate diagram | null |
| Absolute relay lock | `non-final` | The absolute lock has not passed for the next block. | null |
| Absolute block lock | `bad-txns-nonfinal` | A transaction absolute lock has not passed for this block. | null |
| Relative relay lock | `non-BIP68-final` | The input relative locks have not passed for the next block. | null |
| Relative block lock | `bad-txns-nonfinal` | A transaction relative lock has not passed for this block. | null |
| Script lock | `script-verify-failed` | Input 0 failed script verification. | `Locktime requirement not satisfied` |
| Accepted | `accepted` | Accepted on a disposable snapshot. | null |

| Step / try | Tip | Result |
|---|---:|---|
| Bump: same fee, Bob gets one more sat | 102 | Increment too small |
| Bump: add only 100 sats | 102 | Increment too small |
| Bump: add c2, pay 950 sats | 102 | Diagram fails |
| Bump: resend A after B | 102 | Fee below replacement |
| P: before lock | 104 | Absolute relay lock |
| P: miner tries block 105 | 104 | Absolute block lock |
| P: final sequence ignores lock | 104 | Accepted |
| P: exact boundary | 106 | Absolute relay lock |
| P: lock passed | 107 | Accepted |
| Q: before lock | 108 | Absolute relay lock |
| Q: miner tries block 109 | 108 | Absolute block lock |
| Q: MTP equals T | 113 | Absolute relay lock |
| Q: MTP exceeds T | 114 | Accepted |
| Backup: sequence 6, too early | 116 | Relative relay lock |
| Backup: miner tries block 117 | 116 | Relative block lock |
| Backup: sequence 1 | 116 | Script lock |
| Backup: version 1 | 116 | Script lock |
| Backup: sequence `0x80000006` | 116 | Script lock |
| Backup: five confirmations | 120 | Relative relay lock |
| Backup: six confirmations | 121 | Accepted |
| Heir: lock 122 | 122 | Script lock |
| Heir: final sequence | 122 | Script lock |
| Heir: date instead of height | 122 | Script lock |
| Heir: lock 125, too early | 122 | Absolute relay lock |
| Heir: after block 125 | 125 | Accepted |

The old “rejects first-seen conflicts” network test is now **“rejects replacements without an incremental fee”** and gets **`insufficient fee`**.

No numerical discrepancies remain. **I could not see the page**: browser-hash parity and the production build passed, but visual layout at 375 px, keyboard interaction, reduced-motion behavior, and screen-reader output were not verified in a real browser.