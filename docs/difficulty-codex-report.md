Implemented milestone 10. Measurements are saved in [docs/difficulty-results.json](difficulty-results.json).

All required checks passed:

| Check | Result |
|---|---|
| Typecheck | Passed |
| Tests | **1,533 passed**, 39 files |
| Coverage | 99.30% statements, 98.46% branches, 100% functions, 99.69% lines |
| Per-file coverage thresholds | All ≥80% |
| Playground build | Passed |
| JavaScript bundle | 185.45 kB; **73.58 kB gzip** |
| Browser-hash story replay | Passed |

Measured Node v24.16.0 runtimes: `runDifficulty()` **624 ms**, `runUpgrade()` **862 ms**, `runJourney()` **3,099 ms**.

Period averages use the first and last blocks within each period: **15 gaps**.

| Period / blocks | Hashrate¹ | Bits | Difficulty | Real minutes | Header minutes |
|---|---:|---|---:|---:|---:|
| 0 / 0–15 | 256 | `0x2000ffff` | ×1.000000 | 7.993 | 7.993 |
| 1 / 16–31 | 512 | `0x2000bfd6` | ×1.334453 | 8.151 | 8.151 |
| 2 / 32–47 | 512 | `0x20009298` | ×1.746296 | 8.201 | 8.201 |
| 3 / 48–63 | 32 | `0x1f70b58f` | ×2.271297 | 257.492 | 257.492 |
| 4 / 64–79 | 32 | `0x2001c2d6` | ×0.567825 | 48.223 | 48.223 |
| 5 / 80–95 | 32 | `0x20070b58` | ×0.141956 | 6.638 | 6.638 |
| 6 / 96–111 | 32 | `0x20046234` | ×0.228119 | 18.369 | 26.369 |
| 7 / 112–127 | 32 | `0x200ad62d` | ×0.092278 | 8.558 | 37.978 |
| 8 / 128–143 | 32 | `0x20269538` | ×0.025918 | 2.493 | 40.676 |

¹ Tries per 600 seconds.

Each retarget’s difficulty multiplier relative to the preceding period:

| Height | Multiplier |
|---:|---:|
| 16 | ×1.334453268 |
| 32 | ×1.308622895 |
| 48 | ×1.300636796 |
| 64 | ×0.250000508 |
| 80 | ×0.250000000 |
| 96 | ×1.606967322 |
| 112 | ×0.404517671 |
| 128 | ×0.280866087 |
| 144 | ×0.301428831 |

**Block 64 was clamped:** its measured span was 231,743 seconds, reduced to 38,400. Compact truncation explains the small difference from exactly ×0.25. Block 80 also hit that clamp.

Recorded hashes:

```text
16   003ea1e2d0ad3a516f811c743fcd42605321f91c3765489d13dc77364c2dcbe9
32   00461a2335dfb45bc319bd241fbd6134f0977f239acd5382dbc39bcec997a6ab
64   014ea7f04367bcc034af018c0b4246301c99d00c6e3534af204423bed81a6621
112  00cfdff4ebe345ec7799ddc1d81bb168dd273296b0831a6e7fd6a93ea6e57b27
144  381cfad0e0979e800f36b6b6c3cecde9cd3a3fee496b3592ae542bfc822c4999
```

N2 rejected block 112 with **`time-timewarp-attack`**, keeping tip **111**. Subsequent blocks produced `prev-blk-not-found`. N1 finished at block 144 with bits **`0x207fffff`**, reaching powLimit, and difficulty **×0.007812381722**.

At block 144:

- Real clock: `2026-01-05T01:57:07Z`
- Header time: `2026-01-04T17:46:25Z`
- Header lag: **29,442 seconds — 8 hours, 10 minutes, 42 seconds**

The five probes returned `bad-diffbits`, `high-hash`, `time-too-old`, `time-too-new`, and acceptance after advancing the clock one second. The last two used identical block bytes.

Files added:

- [difficulty.ts](../src/sim/difficulty.ts), [clock.ts](../src/sim/clock.ts), [difficulty-story.ts](../src/sim/difficulty-story.ts), [difficulty-data.ts](../src/sim/difficulty-data.ts), [difficulty-checks.ts](../src/sim/difficulty-checks.ts)
- [CLI](../scripts/difficulty.ts), [playground UI](../playground/ui/difficulty.ts), [CSS](../playground/ui/difficulty.css)
- [math tests](../test/sim-difficulty-math.test.ts), [rule tests](../test/sim-difficulty-rules.test.ts), [story tests](../test/sim-difficulty.test.ts), [browser-hash tests](../test/sim-difficulty-browser.test.ts)
- [measurements](difficulty-results.json)

Files changed:

- [block.ts](../src/block.ts), [params.ts](../src/sim/params.ts), [chain.ts](../src/sim/chain.ts), [block-rules.ts](../src/sim/block-rules.ts), [miner.ts](../src/sim/miner.ts), [upgrade.ts](../src/sim/upgrade.ts), [index.ts](../src/index.ts)
- [play.ts](../scripts/play.ts), [journey CLI](../scripts/journey.ts), [playground main](../playground/main.ts), [journey UI](../playground/ui/journey.ts)
- [style test](../test/style.test.ts), [README](../README.md)

Milestones 8 and 9’s recorded numbers remain unchanged, including hashes, payments, fork measurements and final node results. Fixtures were untouched. No git commands, installations or network access were used.

Interpretation: periods 0–8 cover blocks 0–143; block 144 starts period 9 and is reported separately. **I could not see the page**, so visual layout at 375 px, keyboard operation, screen-reader output and reduced-motion behavior remain unverified in a real browser.