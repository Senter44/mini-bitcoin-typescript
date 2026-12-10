Implemented milestone 8 inside this folder. No packages installed, git commands run, or fixtures edited.

Validation passed:

- `npm run typecheck`
- `npm test`: **1,450 tests passed**, 28 files
- `npm run coverage`: **99.32% statements, 98.59% branches, 100% functions, 99.77% lines**; every file meets 80%
- `npm run playground:build`: **160.07 kB JS, 65.21 kB gzip**, below 100 kB
- CLI journey and browser-hash-adapter journey both passed
- `runJourney()`: **3.750 seconds** in Node v24.16.0

Added files:

- `src/sim/`: `params.ts`, `coinbase.ts`, `utxo.ts`, `validate.ts`, `chain.ts`, `mempool.ts`, `wallet.ts`, `miner.ts`, `genesis.ts`, `journey.ts`, `journey-data.ts`, `journey-cheats.ts`, `immutable.ts`, `result.ts`
- `test/`: `sim-wallet.test.ts`, `sim-miner.test.ts`, `sim-consensus.test.ts`, `sim-network.test.ts`, `sim-journey.test.ts`, `sim-edges.test.ts`, `sim-browser.test.ts`, `sim-style.test.ts`, `sim-helpers.ts`
- `scripts/journey.ts`, `playground/ui/journey.ts`, `docs/simulation-results.json`

Changed: `README.md`, `src/{block,keys,index}.ts`, `scripts/{play,playground}.ts`, `playground/main.ts`, `playground/styles.css`, `playground/ui/segwit.ts`, and `test/style.test.ts`.

The actual payment numbers were:

| Payment | Fee (sat) | Actual vsize |
|---|---:|---:|
| Fund Alice | 282 | 141 |
| Alice → Bob | 987 | 141 |
| Busy: 30 sat/vB | 4,230 | 141 |
| Busy: 22 sat/vB | 3,102 | 141 |
| Busy: 15 sat/vB | 2,115 | 141 |
| Busy: 3 sat/vB | 423 | 141 |
| Busy: 1 sat/vB | 141 | 141 |
| X | 705 | 141 |

Block 112 used **3,710 WU**, collected **10,857 sat**, and paid **5,000,010,857 sat** in its coinbase. Only the **1 sat/vB** payment waited; block 113 confirmed it.

| Block | Nonce | Tries |
|---|---:|---:|
| 111 | 757 | 758 |
| 112 | 202 | 203 |
| 113 | 221 | 222 |
| 114 | 322 | 323 |
| 115a | 393 | 394 |
| 115b | 818 | 819 |
| 116 | 797 | 798 |

```text
112
00bdff15cbbb72d65c01596602b9458a3afa0cb93156840bf690415ece4dcab1

115a
00a7b8122aff18a97e92fbbae94f8c53c734dbb2a78653e7fd4136acf2a31915

115b
00410dd01e375792c17a9811ab1375af4acd9a91a6e71e58426e6a5d6c8359aa

116
005971247645273d5e932b717e29d28fbe734f0b96dea8d66719c5b039541b8e
```

Final balances: **Bob 300,000 sat; Alice 699,013 sat**. Bob has five confirmations. X returned to N2’s and N3’s mempools. All seven cheats produced their required rejection codes and preserved N1’s state.

[Complete measured results](simulation-results.json) include every setup block’s hash, nonce, and tries.

I interpreted the requested CLI, playground, README, and style-test wiring as permitted existing-file edits. Malformed bytes additionally return `decode-failed`. I couldn’t see the page, so visual layout, keyboard interaction, and actual browser responsiveness remain unverified.