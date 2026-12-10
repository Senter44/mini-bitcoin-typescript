Implemented milestone 6 entirely inside this folder.

Files added:
- `src/`: `base58.ts`, `bech32.ts`, `address.ts`, `wif.ts`
- `playground/lib/addresses.ts`, `playground/ui/addresses.ts`
- `test/`: `address-fixtures.ts`, `address-codecs.test.ts`, `address-edges.test.ts`, `address-vectors.test.ts`, `address-playground.test.ts`

Files updated:
- `src/index.ts`, `scripts/playground.ts`, `README.md`
- `playground/main.ts`, `playground/ui/keys.ts`, `playground/lib/annotate.ts`
- `test/style.test.ts`, `test/playground-lib.test.ts`

Verification:
- Tests written first and observed failing.
- `npm run typecheck`: passed.
- `npm test`: **1,200 passed**, 16 files.
- `npm run coverage`: **99.01% statements, 98.29% branches, 100% functions, 99.60% lines**. Every per-file threshold passed; all four new core files reached 100%.
- `npm run playground:build`: passed.
- CLI keys, genesis, and all three transactions checked.
- Fixtures and existing core implementations remain unchanged; only exports were added to `index.ts`.

Surprise: four Core Base58 vectors use uppercase hex. Tests compare decoded bytes directly. Additional tests caught a Unicode case-normalization loophole, now fixed.

No unresolved codec questions. **I cannot see the page**, so browser appearance and interactions remain unverified.