Implemented batch 2 entirely within this folder. Fixtures were unchanged; no packages were installed or network used.

**Files created**
- `src/`: `hash.ts`, `reader.ts`, `writer.ts`, `transaction.ts`, `block.ts`, `script.ts`, `sighash.ts`, `verify-input.ts`
- `test/`: `fixtures.ts`, `blocks-transactions.test.ts`, `encoding-script.test.ts`, `verify-input.test.ts`
- `.github/workflows/test.yml`

**Files changed**
- `src/index.ts`, `src/keys.ts`
- `test/ecdsa.test.ts`
- `vitest.config.ts`, `README.md`

**Verification**
- Tests were written first: 52 new tests initially failed; 275 existing tests passed.
- Final `npm run typecheck`: passed.
- Final `npm test`: **333/333 passed**, across 8 files.
- Final `npm run coverage`: passed, with ≥80% enforced per source file.

| Coverage | Result |
|---|---:|
| Statements | 97.92% |
| Branches | 97.50% |
| Functions | 100% |
| Lines | 99.13% |

All four fixture blocks match their expected hashes, transaction IDs, merkle roots, and proof of work. All **eight spending inputs verify**. No historic signature needed special handling; strict DER remains unchanged.

**Reviewer decisions:** parsed structures are frozen with defensive byte copies; versions use signed int32; hashes use internal order except display formatting; proof of work enforces the mainnet target limit. Signature verification supports only the specified P2PK/P2PKH templates and SIGHASH_ALL.

No unresolved implementation uncertainty. GitHub CI was configured but has not run remotely.