Implemented all five fixes. Both reviewer fixes are preserved; original `src/` files outside `src/hashes/` and all fixtures are unchanged.

Changed 22 files:

- `playground/`: `main.ts`, `node-crypto-browser.ts`, `styles.css`, `vite.config.ts`
- `playground/lib/`: `annotate.ts`, `format.ts`, `merkle-levels.ts`, `mining.ts`, **new `opcodes.ts`**
- `playground/ui/`: `blocks.ts`, `bytes.ts`, `dom.ts`, `keys.ts`, `mining.ts`, `sign.ts`, `transactions.ts`
- `src/hashes/`: `ripemd160.ts`, `sha256.ts`
- `test/`: `browser-core.test.ts`, `playground-lib.test.ts`, `pure-hashes.test.ts`, **new `style.test.ts`**

Validation:

| Check | Result |
|---|---|
| Baseline tests | 865 passed |
| `npm run typecheck` | Passed |
| `npm test` | 913 passed across 12 files |
| `npm run coverage` | Passed, including per-file thresholds |
| `npm run playground:build` | Passed |

Coverage: **98.69% statements, 98.09% branches, 100% functions, 99.48% lines**. Build and coverage artifacts were regenerated.

Longest scoped line: **110 characters**, enforced by the new style test. Longest function: **45 lines**. Split `mount`, `keysSection`, `tree`, `blocksSection`, `byteViewer`, `signSection`, `transactionsSection`, `miningSection`, and `scriptDetail` into named helpers.

I could not see the page. The 375 px layout and screen-reader announcements remain unverified in a real browser; these are the remaining uncertainties.