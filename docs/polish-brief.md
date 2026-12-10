# Polish brief for Codex: five fixes from `docs/playground-review.md`

You are Codex. Afterwards Claude will diff your changes against a snapshot, run every check, and re-test the page in a
real browser. Read `docs/playground-review.md` first, especially "For a later pass", items 1–5.
Work only inside this folder. There is no network access; do not install packages.

**Do not change behaviour beyond these five items.** Keep both reviewer fixes:
- the `.byte-segment` margin and text-align rule in `playground/styles.css`;
- the reviewer-added `parseBtc('10.5')` test.

Do not touch the original `src/` files (anything outside `src/hashes/`) or the fixtures.

## 1. Readability (the biggest item)
Reformat `playground/**/*.ts`, `playground/styles.css`, `src/hashes/*.ts`, and the three playground test files
(`test/pure-hashes.test.ts`, `test/browser-core.test.ts`, `test/playground-lib.test.ts`):
- **One statement per line.** No `a(); b(); c();` lines and no `if (...) { x; y; }` on one line.
- **Lines of 110 characters at most.** Break long calls one argument per line, and long `el(...)` trees one child per
  line, so the nesting reads like the page structure.
- CSS: one declaration per line, rules grouped by section with a short comment header.
- Where a function now passes 50 lines, split it into named helpers. Keep the names descriptive.
- Add `test/style.test.ts`: it reads those files and fails if any line is longer than 110 characters, naming the file
  and line number. This keeps the code readable from now on.

This is a pure reformat: the tests must pass before and after with no change in behaviour.

## 2. Merkle diagram: never split a pair across rows
In `playground/ui/blocks.ts` and the CSS, wrap each pair of nodes on a level in its own `.tree-pair` box: a subtle
border, the two nodes side by side, `flex-wrap: nowrap` inside. Rows may wrap only *between* pairs. The root level
has a single node and no pair box. Label each pair box for screen readers, e.g. "Pair 4: #6 and #7".
At 375 px the page must still have no horizontal scroll (a pair box may stack its two nodes if needed).

## 3. Opcode names in script details
Add `playground/lib/opcodes.ts` with `opcodeName(opcode)`. Cover:
- OP_0; OP_PUSHDATA1, OP_PUSHDATA2, OP_PUSHDATA4; OP_1NEGATE; OP_1–OP_16;
- OP_NOP, OP_VERIFY, OP_RETURN, OP_DUP, OP_EQUAL, OP_EQUALVERIFY;
- OP_RIPEMD160, OP_SHA256, OP_HASH160, OP_HASH256, OP_CODESEPARATOR;
- OP_CHECKSIG, OP_CHECKSIGVERIFY, OP_CHECKMULTISIG, OP_CHECKMULTISIGVERIFY.

Anything else becomes `OP_UNKNOWN(0x..)`.

Use it in `annotate.ts`:
- Opcodes read `OP_DUP`, not `opcode 0x76`.
- Name the template from `src`'s `isP2PKH` / `isP2PK`, e.g. `"P2PKH (pay to public key hash): OP_DUP OP_HASH160
  push 20 bytes: <hex> (public key hash) OP_EQUALVERIFY OP_CHECKSIG"`.
- P2PK scripts say "public key" for their push.

Write tests first for `opcodeName` (every listed name, plus an unknown) and for the new details on the real fixture
scripts.

## 4. Plurals
Add `plural(count, singular, pluralForm = singular + 's')` to `playground/lib/format.ts` (tested). Use it wherever a
count meets a noun, for example "1 transaction" and "push 1 byte".

## 5. A quieter Keys panel for screen readers
Remove `aria-live` from the whole Keys output panel. Add one short visually-hidden live summary that updates after the
debounce, e.g. "Public key updated: compressed 03738ff4…b2f5". Check the other sections for the same problem (a live
region wrapping large content) and fix any you find the same way.

## When you finish
Run `npm run typecheck`, `npm test`, `npm run coverage` and `npm run playground:build`. Report:
- the files changed;
- the test count and results, and coverage;
- the longest line now;
- any function you split;
- anything you were unsure about.

You cannot see the page, so say so. Do not claim something passed unless you ran it.
