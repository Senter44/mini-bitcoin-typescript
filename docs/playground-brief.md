# Playground brief for Codex: "Mini Bitcoin Lab" browser page (README milestone 6, stretch)

You are Codex, building a browser playground for this project. Afterwards Claude will read every file, run the tests,
mutation-test them, and click through the page in a real browser at desktop and phone widths.
Read `README.md`, `docs/batch-2-review.md`, `src/`, and `scripts/playground.ts` (the terminal version of these demos) first.
Work only inside this folder. There is no network access; do not install packages. Vite 8.4.2 is already installed
(it comes with Vitest).

## Goal
One web page where the owner can *play* with the real library: make keys, sign and tamper, take a real 2010
transaction apart byte by byte and try to forge it, explore real blocks and their merkle trees, and mine a toy block.
**Every result must come from the code in `src/`**. Never re-implement the Bitcoin logic in the page.

## Problem to solve first: `node:crypto` in the browser
`src/hash.ts` (createHash sha256 / ripemd160) and `src/ecdsa.ts` (createHmac sha256) import `node:crypto`. Keep them as
they are: Node stays fast and the reviewed code stays untouched. For the browser:
1. **Write the hashes from scratch** in `src/hashes/`: `sha256.ts` (FIPS 180-4), `ripemd160.ts` (Dobbertin, Bosselaers
   and Preneel, 1996), `hmac.ts` (RFC 2104, HMAC-SHA256). Export them from `src/index.ts` as `pureSha256`,
   `pureRipemd160` and `pureHmacSha256`, because `sha256` is already taken. Use clear, commented, teaching-quality
   code: name the constants, explain the padding, keep the rounds readable.
2. `playground/node-crypto-browser.ts`: a tiny stand-in exporting `createHash(algorithm)` ('sha256' | 'ripemd160') and
   `createHmac('sha256', key)`, each with chainable `update(bytes)` and `digest()` → `Uint8Array`. Throw a clear error
   for an unsupported algorithm or a second `digest()`.
3. The Vite config aliases `node:crypto` to that file. The page therefore runs the unchanged `src/` code on the
   from-scratch hashes.

## Files
| Path | Contents |
|---|---|
| `src/hashes/sha256.ts`, `ripemd160.ts`, `hmac.ts` | From-scratch hashes (above). |
| `playground/index.html`, `playground/main.ts`, `playground/styles.css` | The page. |
| `playground/ui/*.ts` | One module per section, plus a small DOM helper (`el(tag, attrs, ...children)` using `textContent`). |
| `playground/lib/*.ts` | **Pure, DOM-free, unit-tested** logic: `annotate.ts`, `merkle-levels.ts`, `mining.ts`, `format.ts` (see below). |
| `playground/node-crypto-browser.ts` | The `node:crypto` stand-in. |
| `playground/vite.config.ts` | `root` = playground folder, `base: './'` (relative asset paths, so the build works from any folder or host), the alias, `build.outDir` = `../dist/playground`, `emptyOutDir: true`. |
| `tsconfig.playground.json` | Extends the main config, with `module: ESNext`, `moduleResolution: Bundler`, `resolveJsonModule`, DOM libs; includes `playground` and `src`. |

Load the fixtures with JSON imports from `../test/fixtures/` (bundled into the page). Do not edit the fixtures.

## Pure logic (write the tests first)
- `annotateTransaction(bytes)` → readonly segments `{ start, end, field, label, detail }`. Fields: version,
  input count, previous txid, vout, script length, scriptSig, sequence, output count, value, script length,
  scriptPubKey, locktime. `detail` is the decoded meaning (e.g. `"10.00000000 BTC"`, `"spends output 0"`,
  `"push 71 bytes: DER signature + hash type 0x01"`, `"push 65 bytes: uncompressed public key"`).
  `annotateHeader(bytes)` does the same for the six header fields.
- `merkleLevels(txidBytes)` → every level from leaves to root, each node flagged `duplicate: true` when it is the
  copied last hash on an odd level.
- `mineBatch(header, startNonce, count, target)` → `{ found: nonce | null, next, lastHash }`: pure, so the page can call it
  in small slices.
- `format.ts`: BTC amounts from satoshis, display hex, leading zero bits, durations.

## Page (design)
Match the owner's existing **Bitcoin Lab** pages (`../../learning-workspace/docs/bitcoin-ecc/assets/bitcoin-lab.css`):
**copy the tokens, do not link the file**.
- **Light theme:** paper `#fbfbf9`, surface `#fff`, soft `#f1f2ef`, ink `#17232e`, muted `#58646d`, line `#dbdfde`,
  accent `#f7931a`, accent-ink `#a54d06`, tint `#fff0dc`, navy `#101e2a`.
- **Dark theme** (on `:root[data-theme="dark"]`): paper `#0f1821`, surface `#17232f`, soft `#20303b`, ink `#edf1f3`,
  muted `#b2bec5`, line `#344550`, accent-ink `#ffac4f`, tint `#382a1b`.
- Font stacks:
  - mono: `"Cascadia Code", Consolas, "SFMono-Regular", "Liberation Mono", monospace`
  - sans: `"DM Sans", "Leelawadee UI", "Segoe UI", Tahoma, Arial, sans-serif`
- No external fonts, CDNs, images or requests: the page must work offline and inside a sandboxed host.
- Shape language: the mono uppercase "kicker" with a short orange rule, cards with a 1px line border and 12px radius,
  and **bytes shown on navy panels** (like `.scene-panel`).
- Valid and invalid must never rely on colour alone:
  - **VALID:** green (`#1f7a4d` light / `#5fd39a` dark) with a ✓ and the word "valid".
  - **INVALID:** red (`#b42318` light / `#ff8a80` dark) with a ✗, the word "invalid" and the reason.
- Byte fields get one consistent colour each, readable on navy (contrast ≥ 4.5:1), with a legend. The same colours
  are used in the hex and in the details panel.
- Layout: a sticky top bar (brand "Mini Bitcoin Lab" with an orange mark, section links, theme toggle), a short hero
  ("Everything here runs the TypeScript in `src/`: no crypto library does the math"), a clear warning: "Educational,
  variable-time code. Never type a real private key", then five sections. Desktop grids collapse to one column below
  780px with **no horizontal page scroll at 375px** (hex panels wrap or scroll inside themselves).

### 1. Keys
- An input (default `mini bitcoin`). If the text is a whole number from 1 to N−1, use it as d directly, so typing `1`
  shows that d = 1 gives G. Otherwise d = SHA-256(text) mod (N−1) + 1, labelled as a toy.
- Show d, Q.x, Q.y and the 33-byte compressed key, with the 02/03 prefix byte highlighted and explained (parity of y).

### 2. Sign and verify
- A message box. Show SHA-256(message), r, s and the DER bytes coloured by part (SEQUENCE, length, INTEGER r,
  INTEGER s), plus "low-s ✓".
- A verifier card with an editable copy of the message and a "use someone else's key" switch. A live
  valid/invalid seal (`aria-live="polite"`).

### 3. Anatomy of a real transaction
- A picker for the three spends in `spends.json`.
- The raw bytes as coloured segments. Hover, focus or click a segment to show its field, offset and decoded detail in
  a side panel.
- Because hundreds of tab stops are unusable, also provide a collapsible "field list" table with the same
  information for keyboard and screen-reader users.
- Each input's verification result.
- **Forge it:** an editable amount for output 0 (BTC). On change, rerun `verifyInput` on every input and show ✗ with
  the reason, plus a Reset button.

### 4. Block explorer
- Tabs for blocks 0, 170, 100000 and 100002.
- Header fields (display hashes, UTC time, bits in hex, nonce) and the block hash.
- A proof-of-work meter: leading zero bits of the hash against the bits the target needs, with ✓ from
  `checkProofOfWork`.
- A transaction list (short txid, inputs, outputs, total out).
- **A merkle tree diagram** from `merkleLevels`: short-hash boxes per level, duplicated boxes dashed and labelled
  "copy", and the root compared with the header (✓). Block 100002, with 9 transactions, must show the copies on
  each odd level.

### 5. Mine a toy block
- A zero-bits slider (8–24, default 16) and a message input. The toy header is the genesis header with the current
  time and `merkleRoot = pureSha256(message)`.
- Start and Stop buttons. Mining runs in **slices of about 16 ms** (`setTimeout`/`MessageChannel` between
  `mineBatch` calls), so the page never freezes and Stop works at once. Inputs are disabled while mining.
- Live readout, about 10 times a second: nonce, current hash, hashes/s, elapsed time.
- When found: the hash with its leading zeros highlighted, tries against the expected 2^bits, and the estimated
  time at this speed for block 0's (~32 bits) and block 100000's (~45 bits) difficulty, computed from the fixtures'
  `bits`.
- Respect `prefers-reduced-motion`: numbers update, nothing animates.

## Quality rules
- Accessibility: landmarks, a label on every input, visible `:focus-visible`, keyboard-operable tabs and switches,
  AA contrast in both themes.
- **Security:** user text and data reach the DOM only through `textContent` or attributes. Never use `innerHTML` with
  a dynamic value.
- Debounce input-driven crypto (~150 ms). Scalar multiplication is slow in BigInt.
- The theme choice may use `localStorage`, wrapped in try/catch: sandboxed hosts can block it. Default to the OS
  preference.
- Functions under 50 lines, files under 400 lines, immutable data, no `any`, no `console` in `src/` or `playground/`.

## Tests and tooling
- **Hashes:** known vectors (SHA-256: "", "abc", the 448-bit "abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq",
  one million "a"; RIPEMD-160: the paper's vectors; HMAC: RFC 4231 cases 1–4, 6 and 7). Differential tests against
  `node:crypto` for **every length 0–300** and 200 seeded random lengths up to 5000. The stand-in's streaming
  `update` with random chunk splits must equal one-shot hashing.
- **Core library on the from-scratch hashes:** in one test file, `vi.mock('node:crypto', ...)` with the browser stand-in.
  Then rerun the "Satoshi Nakamoto" RFC 6979 vector, the genesis block hash, and one real fixture input verification.
- **Pure lib:**
  - annotate segments are contiguous and cover every byte of every fixture transaction and header exactly;
  - the labels are right for a known transaction;
  - `merkleLevels` root equals `merkleRoot` and the header for all fixture blocks, with the duplicate flags right
    for 3 and 9 leaves;
  - `mineBatch` finds a nonce for 8 zero bits and its hash meets the target.
- Coverage: add `playground/lib/**/*.ts` and `playground/node-crypto-browser.ts` to the Vitest coverage `include`;
  per-file 80% still applies.
- npm scripts:
  - `"playground": "vite --config playground/vite.config.ts"`
  - `"playground:build": "vite build --config playground/vite.config.ts"`
  - `typecheck` must also check `tsconfig.playground.json`.
- Add `dist/` to `.gitignore`. Add `npm run playground:build` to `.github/workflows/test.yml`.
- **Do not start the dev server.** It never exits and would hang your run. Run the build instead.
- README: add the playground commands to "Play with it" (`npm run playground` opens it at the printed local URL),
  and update Status: milestone 6, playground page; addresses and SegWit still to come.

## When you finish
Run `npm run typecheck`, `npm test`, `npm run coverage` and `npm run playground:build`. Report:
- files created and changed;
- the test count and results, and coverage;
- the built JS and CSS sizes;
- decisions the reviewer should check;
- what you could not verify (you cannot see the page: say so).

Do not claim something passed unless you ran it.
