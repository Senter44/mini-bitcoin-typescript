Implemented batch 1.

- **Created:** `src/{field,point,keys,ecdsa,der,bytes,index}.ts`; `test/{helpers,field-bytes.test,point-keys.test,ecdsa.test,oracle.test,der.test}.ts`.
- **Updated:** README with an appended Status section.
- **Validation:** `npm run typecheck`, `npm test`, and `npm run coverage` passed. **275 tests passed across 5 suites**, including 200 seeded noble comparisons. Initial tests failed before implementation.
- **Coverage:** statements **96.75%**, branches **97.16%**, functions **100%**, lines **97.97%**. All 80% thresholds passed.
- **Unresolved failures:** None.
- **Reviewer decisions:** `verify` accepts high-s; `isLowS` provides the policy check. DER excludes the sighash byte and separates encoding validity from scalar validity. Point arithmetic expects valid curve points.
- **Limits:** Rare RFC6979 rejection/retry branches remain unexercised. The implementation is educational, variable-time, and unsuitable for real keys.