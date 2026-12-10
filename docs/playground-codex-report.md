Implemented all five playground sections.

**Files created**

- `src/hashes/`: `sha256.ts`, `ripemd160.ts`, `hmac.ts`, `padding.ts`
- `playground/`: `index.html`, `main.ts`, `styles.css`, `fixtures.ts`, `node-crypto-browser.ts`, `vite.config.ts`, `vite-env.d.ts`
- `playground/lib/`: `annotate.ts`, `merkle-levels.ts`, `mining.ts`, `format.ts`
- `playground/ui/`: `dom.ts`, `bytes.ts`, `keys.ts`, `sign.ts`, `transactions.ts`, `blocks.ts`, `mining.ts`
- `test/`: `pure-hashes.test.ts`, `browser-core.test.ts`, `playground-lib.test.ts`
- `tsconfig.playground.json`

**Files changed:** `src/index.ts`, `package.json`, `vitest.config.ts`, `.gitignore`, `.github/workflows/test.yml`, `README.md`. Existing crypto implementations and fixtures remain unchanged.

| Check | Result |
|---|---|
| `npm run typecheck` | Passed |
| `npm test` | **865 passed**, 11 files |
| `npm run coverage` | Passed every per-file threshold |
| `npm run playground:build` | Passed |

Coverage: **98.67% statements, 98% branches, 100% functions, 99.41% lines**. New hashes, adapter, and pure helpers have full measured coverage.

Built assets in `dist/playground/`:

- JavaScript: **57,717 bytes**; Vite reports **22.09 kB gzip**
- CSS: **7,479 bytes**; Vite reports **2.51 kB gzip**

Reviewer checks:

- The crypto adapter buffers copied update chunks until `digest()`.
- Hashes retain internal byte order; display hashes reverse it.
- Mining uses ~16 ms slices and a separate toy target; historical estimates use the fixtures’ exact targets.
- Byte viewers use one roving tab stop plus accessible field tables.
- Static checks found no size-rule violations; byte-colour contrast is at least **9.86:1**.

I could not see the page. Desktop/375px layout, browser keyboard and screen-reader behaviour, and actual Stop responsiveness remain unverified. No packages were installed, network access used, or dev server started.