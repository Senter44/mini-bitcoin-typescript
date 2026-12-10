Implemented milestone 9. Measurements are saved in [docs/upgrade-results.json](upgrade-results.json).

- **Checks:** `typecheck`, `npm test`, `coverage`, and `playground:build` passed.
- **Tests:** 1,482 passed across 34 files, including browser-hash execution.
- **Coverage:** 99.34% statements, 98.47% branches, 100% functions, 99.73% lines. All configured per-file thresholds passed.
- **JavaScript:** 174,100 bytes; **69.86 kB gzip** reported by Vite.
- **Node v24.16.0 timings:** `runUpgrade()` **1.129 s**; `runJourney()` **3.709 s**, versus **3.771 s** before the `confirmed` fix. These are individual measurements.
- **Milestone 8:** recorded hashes, nonces, fees, payments, and final results remain unchanged.

| Period | Blocks | Signals | State |
|---|---|---|---|
| 0 | 0–15 | 0/16 | DEFINED |
| 1 | 16–31 | 8/16 | STARTED |
| 2 | 32–47 | 11/16 | STARTED |
| 3 | 48–63 | 12/16 | STARTED |
| 4 | 64–79 | 12/16 | LOCKED_IN |
| 5 | 80–95 | 0/16 | ACTIVE |
| 6 | 96–105, incomplete | 0/16 | ACTIVE |

Lock-in starts at **64**; activation starts at **80**.

Block 101’s payment pays Bob **1,000,000 sat**, with fee **282 sat** and change **4,998,999,718 sat**. It occupies **223 bytes with witness**, **113 without**.

```text
txid:  21f5c44bedf84b39d015542b1d49a6da1a011426095f5c653f97bcff24164a69
wtxid: b37d11322b2cc94a1a59b2def7b69d87617a0c83b7191f45fd3554ce3123a36b
```

| Block | Hash |
|---|---|
| 102, theft | `00c14600c33ad03b4d3485675247fc394e25ce1159a68b47c4e947e50d48d8a8` |
| 102′ | `009669a19b231adf88f89c3673d89a4097af82354aa074f817d18cc43c836fed` |
| 103′ | `00a18cbfb86435d4da1a0257adc85f56013788fe44aa9da689e8aaad765dd3c9` |
| 104, big | `00e9b11f0aa8b8108cf871f2ebc5c076908f173d66ce6bffab789e553306c3d0` |
| 104′ | `00963de236357d1eae494f20fca32d78b6a53b163f3b2ffb49b0e78cc0c7b4d0` |
| 105′ | `00301a03af935191bf59229950a7136b2f57c388158743e0ede07248d6a9cc78` |
| 105 | `00ae86da914befbf2b5f3531cc0982feb87ad9f6a3c635a93d77f2e2d2156f0a` |

Big block 104 measures **1,000,231 stripped bytes**, **4,000,960 WU**. Final tips: **N1 and N3 → 105′**, **N2 → 105**, using the full hashes above. Bob holds **1,000,000 sat on both chains**. N3’s healing reorg drops one block, adds two, and returns zero transactions. All five cheats produce their required rejection codes.

Files added:

- `src/sim/`: `versionbits.ts`, `block-rules.ts`, `relay.ts`, `upgrade.ts`, `upgrade-data.ts`, `upgrade-cheats.ts`
- `scripts/upgrade.ts`
- `playground/ui/upgrade.ts`, `playground/ui/upgrade.css`
- `test/`: `sim-versionbits.test.ts`, `sim-upgrade.test.ts`, `sim-upgrade-rules.test.ts`, `sim-upgrade-edges.test.ts`, `sim-upgrade-browser.test.ts`
- `docs/upgrade-results.json`

Files changed:

- `src/sim/`: `params.ts`, `chain.ts`, `validate.ts`, `mempool.ts`, `coinbase.ts`, `miner.ts`, `genesis.ts`
- `src/verify-input.ts`, `src/index.ts`
- `scripts/play.ts`, `playground/main.ts`, `test/style.test.ts`, `README.md`
- Generated build and coverage outputs were refreshed.

One brief conflict required a compatibility exception: milestone 8’s always-active custom caps below 4,000,000 WU retain `bad-blk-weight`; upgrade deployments use the requested length-first checks. This preserves the unchanged existing test.

I could not see the page, so visual layout at 375 px, keyboard interaction, and reduced-motion behavior remain unverified in a real browser. No Git commands, package installs, or fixture edits were made.