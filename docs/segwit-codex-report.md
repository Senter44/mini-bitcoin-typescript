Implemented SegWit v0. (Codex final message; a self-link with a local path was removed by the reviewer.)

- **Changed:** transaction, sighash, script, input-verification and block modules; playground fixtures, annotations and transaction/block views; CLI commands; existing block/style tests; README.
- **Added:** SegWit UI and CLI modules, offline subset generator and generated JSON, fixture helper, and four test files. The report lists every path.
- **Validation:** typecheck, tests, coverage and playground build passed. **1,361 tests passed**, including all 89 inputs and 13 BIP 143 vectors.
- **Coverage:** statements **99.28%**, branches **98.51%**, functions **100%**, lines **99.67%**. Every measured file exceeds 80%.
- **Bundle:** **137.50 kB JS; 58.52 kB gzip** as reported by Vite.
- **Surprises:** the mixed transaction’s legacy P2SH inputs correctly ignore changed amounts; block 620394’s commitment is not its final output.
- **Unverified:** I cannot see the page and did not test it in a browser. No unresolved fixture failures remain.

Supplied fixtures were untouched. Everything stayed inside this folder. The requested commit remains incomplete because Git was denied permission to create `.git/index.lock`; all changes and generated data remain saved locally.