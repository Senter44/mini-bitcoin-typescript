# Playground review: Claude (Opus 5.5), 2026-12-10

Built by Codex (gpt-6-astra, high) from `playground-brief.md`. Codex's own report: `playground-codex-report.md`.

## Verdict: **Approved**, after two small reviewer fixes (one test, one CSS rule)

## What I checked myself
| Check | Result |
|---|---|
| `npm run typecheck` (main and playground configs) | Pass |
| `npm test` | 865 / 865 pass, 11 files |
| `npm run coverage` | 98.67 / 98.00 / 100 / 99.41%; the 80% floor applies per file and now also covers `playground/lib` and the adapter |
| `npm run playground:build` | JS 57.7 kB (22.1 kB gzip), CSS 7.5 kB (2.5 kB gzip) |
| Original `src/` code and fixtures | Unchanged. The only additions are `src/hashes/` and three exports in `index.ts`. Fixture checksums match. |
| `innerHTML`, `eval`, `console`, `any` | None in `src/` or `playground/` |
| Read every new file | Done (notes below) |

## The key question: does the page really run the reviewed code on the from-scratch hashes?
Yes. I broke each from-scratch hash on purpose. Each time, the `browser-core` tests (the core library with `node:crypto`
mocked out) failed together with the hash tests. So the mock is active, and the page's crypto path is the
hand-written one. Independent check: the browser shows the same key for "mini bitcoin" (`d4b31fd3…`, Q.x `738ff4…`)
as `npm run play`, which uses Node's built-in hashes.

## Mutation test (10 deliberate bugs)
| Deliberate bug | Failing tests (files) |
|---|---|
| SHA-256 round constant off by one | 513 (pure-hashes, browser-core) |
| RIPEMD-160 right-lane constant changed | 511 (pure-hashes, browser-core) |
| HMAC inner pad 0x36 → 0x37 | 508 (pure-hashes, browser-core) |
| Padding writes the length in bytes, not bits | 520 (pure-hashes, browser-core) |
| Adapter keeps only the first `update()` chunk | 480 (pure-hashes, browser-core) |
| Merkle copy not flagged | 2 |
| Annotated sequence field 3 bytes wide | 1 |
| Mining reports the wrong nonce | 1 |
| **BTC fraction padded on the wrong side** | **0 at first, now 1**: see fix 1 |
| Leading zero bits off by one | 1 |

## Browser test (production build, `vite preview`)
| Section | What I did | Result |
|---|---|---|
| Load | Open the page | No console errors, **no network requests** (works offline) |
| Keys | Typed `1` | Shows G (`79be667e…`), 02 prefix, "y is even" |
| Sign | Added "!" to the verifier message | ✗ invalid, in red with a reason |
| Transaction | Hovered the value bytes; set output 0 to `10.5` | "Output 0: value · 10.00000000 BTC"; then ✗ Invalid signature |
| Blocks | Block 100,002 | Tree 10 → 6 → 4 → 2 → 1 with "copy of 8 / 4 / 2" dashed; root `2fda58e5…` ✓ |
| Mine | 16 bits, then 24 bits plus Stop | Found `0000a832…` (~39k hashes/s, page stayed responsive); Stop froze the nonce at once |
| Phone, 375 px | Measured page width | 375 px, no element overflows |
| Dark theme | Toggled and reloaded | Readable, and the choice persists |

## Reviewer fixes
1. **Test gap in the amount parser.** Every test used 8-decimal amounts, so a parser that padded `10.5` into
   10.00000005 BTC would pass. I added `parseBtc('10.5')` and `parseBtc('0.1')` cases in `test/playground-lib.test.ts`,
   marked as reviewer-added. The deliberate bug now fails 1 test, and Codex's code is unchanged.
2. **Byte viewer showed no field boundaries.** Each field is a `<button>`. Buttons sat flush against each other, and a
   button centres its text, so `01 00 00 00` + `01` read as `01 00 00 0001`, and wrapped fields were centred. Fixed in
   `playground/styles.css` (`.byte-segment`) with `margin-right: 1.2ch; text-align: left`, marked with a comment.
   Re-checked in the browser.

## For a later pass (no need to fix now)
1. **Readability:** `playground/ui/*.ts` has lines up to 211 characters, with several statements per line. It works,
   but it is hard to learn from. A formatter (Prettier) would fix it mechanically.
2. **Merkle diagram:** at desktop width the 10 leaves wrap 7 + 3, which splits pair #6/#7 across rows. Group each pair
   in its own box so a row never breaks a pair.
3. **Script details:** show opcode names (`OP_DUP OP_HASH160 … OP_EQUALVERIFY OP_CHECKSIG`) instead of `opcode 0x76`.
4. "1 transactions": fix the plural.
5. The whole Keys panel is a live region, so a screen reader re-reads it on every keystroke. Announce a short
   summary instead.
6. Not verified: screen readers, Firefox and Safari, a real phone.
7. The batch-2 follow-ups are still open (see `batch-2-review.md`).

---

# Polish pass: Claude (Opus 5.5), 2026-12-10

Codex fixed items 1–5 above from `polish-brief.md` (its report: `polish-codex-report.md`).
**Verdict: approved, with no reviewer changes needed.**

| Check | Result |
|---|---|
| `npm run typecheck` | Pass |
| `npm test` | 913 / 913 pass, 12 files (48 new tests) |
| `npm run coverage` | 98.69 / 98.09 / 100 / 99.48%, all per-file floors pass |
| `npm run playground:build` | JS 60.3 kB (23.2 kB gzip), CSS 7.8 kB (2.6 kB gzip) |
| Untouched | Original `src/` (outside `src/hashes/`) and fixtures identical to the snapshot |
| Both reviewer fixes kept | Yes |
| CSS reformat | A rule-by-rule comparison shows every old rule unchanged; only the new `.tree-pair` rules were added |
| New `test/style.test.ts` | Proven to fail: an added 123-character line was reported with file and line number |

**Mutation test, re-run on the reformatted code.** All 10 earlier deliberate bugs are still caught, as are 2 new ones:
- `OP_n` numbered one too low: 16 tests fail;
- plural wrong for zero: 1 test fails.

**Browser (production build):**
| Item | Result |
|---|---|
| 1. Readability | Whole page re-tested after the reformat: keys, sign, forge, mining, tabs and byte-viewer arrow keys all work; no console errors |
| 2. Merkle pairs | Block 100,002 at 1280 px: 10 leaves in 5 pair boxes over 2 rows, **0 split pairs**, labelled "Pair 1: #0 and #1". At 375 px each pair stacks, and the page is exactly 375 px wide |
| 3. Opcode names | "P2PKH (pay to public key hash): OP_DUP OP_HASH160 push 20 bytes: 2b6ba7c9… (public key hash) OP_EQUALVERIFY OP_CHECKSIG". P2PK reads "push 65 bytes: 04ae1a62… (public key) OP_CHECKSIG" |
| 4. Plurals | "1 transaction" (block 0), "9 transactions" (block 100,002) |
| 5. Live regions | The Keys panel is no longer a live region. It announces one line, e.g. "Public key updated: compressed 0279be66…1798". Every remaining live region is a short sentence |

**Still open:**
- screen readers, Firefox and Safari, a real phone;
- the batch-2 follow-ups;
- CI has never run (no remote yet).
