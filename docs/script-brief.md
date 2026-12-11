# Milestone 13 brief for Codex: a real Script engine, and hash-time-locked payments (HTLCs)

You are Codex, building milestone 13. Afterwards Claude will read every file, run the tests, mutation-test them, and
try the page in a real browser. Before you start, read:
- `README.md`, `docs/timelock-brief.md` and `docs/timelock-review.md` (milestone 12 and its follow-ups);
- `src/script.ts`, `src/verify-input.ts`, `src/verify-taproot.ts`, `src/sighash.ts`, `src/timelock.ts`,
  `src/ecdsa.ts`, `src/der.ts`, `src/keys.ts`, `src/schnorr.ts`, `src/taproot.ts`, `src/transaction.ts`;
- everything in `src/sim/`, especially `validate.ts`, `mempool.ts`, `chain.ts`, `wallet.ts`, `timelock-data.ts`,
  `timelock-story.ts`, `timelock-tries.ts` and `taproot-checks.ts`;
- `playground/ui/timelocks.ts`, `scripts/timelocks.ts`, `scripts/play.ts`, `test/sim-timelock*.test.ts`,
  `test/timelock-*.test.ts`, `test/sim-helpers.ts` and `test/helpers.ts` (copy their patterns);
- `.core-ref/` (new, gitignored): Bitcoin Core v32.1 source files to translate from. Start with `README.txt`;
- the new fixtures, written by Claude (do not edit them):
  - `test/fixtures/core-script-tests.json`: Core's `script_tests.json`, unchanged;
  - `test/fixtures/core-sighash.json`: Core's `sighash.json`, unchanged;
  - `test/fixtures/scripts.json`: error texts, opcode names, flag lists, text-form samples, and the story numbers.

Work only inside this folder. There is no network access; do not install packages. Do not run git: save your files in
the folder and Claude will commit them. **Your final message is your report.** Claude saves it as
`docs/script-codex-report.md`, so do not write that file yourself.

## Goal
Today the project checks spends by **recognising a few fixed script shapes** (P2PKH, P2WPKH, P2SH multisig, two
tapscript leaf shapes, …). Real Bitcoin runs a small **stack machine** over any script. Two parts:

1. **The engine.** Translate Bitcoin Core's script interpreter (`EvalScript`, `VerifyScript`, the signature
   checker, and the legacy/SegWit/Taproot signature hashes) into TypeScript, and pass **all 1,284** of Core's
   script test rows with the exact error. Then every spend in the simulator goes through it.
2. **The story.** A hash-time-locked payment (HTLC, BIP 199) routed Alice → Bob → Carol, the building block of the
   Lightning Network: "Carol gets the coin if she shows the secret; otherwise Bob takes it back after block 112."

Also new: the **mempool checks extra relay rules** ("policy") that blocks do not. A payment can be valid in a block
but refused by the mempool, as in Bitcoin Core.

Everything stays in memory and deterministic, as in milestones 8–12.

## Already checked by Claude (sources and numbers)
Read on 2026-12-11. Rules: Bitcoin Core **v32.1** `src/script/interpreter.cpp` and `.h`, `script.cpp` and `.h`
(`GetOp`, `GetOpName`, `IsPushOnly`, `FindAndDelete`, `CheckMinimalPush`), `script_error.cpp`, `pubkey.cpp`
(`ecdsa_signature_parse_der_lax`, `CPubKey`), `core_io.cpp` (`ParseScript`, `ScriptToAsmStr`),
`policy/policy.h` (the flag sets); the mempool reason codes from `validation.cpp` of v29.0 and v30.0. Test data:
master `script_tests.json` (commit `f31369904127`, 2026-12-10; 55 rows newer than v32.1, same rules) and
`sighash.json`. Master's interpreter differs from v32.1 only by refactoring.

**Claude's own check.** Claude wrote a separate JavaScript engine from the same sources and ran it:
- all 1,284 rows of `core-script-tests.json`: **1,284 exact error matches**;
- 64 random flag variations per row, as Core's test does (below): **70,544 runs, 0 wrong**;
- all 500 vectors of `core-sighash.json` through the legacy signature hash: **500 match** (251 have negative hash
  types, 17 are `SIGHASH_SINGLE` types; many scripts contain `OP_CODESEPARATOR`);
- every earlier story (`runJourney`, `runUpgrade`, `runDifficulty`, `runTaproot`, `runTimelocks`) with the engine
  plugged in as described under "Flags": **all five results unchanged**, and no payment hit a relay-only failure;
- signatures really are checked: flipping one byte in each signature of Core's passing rows made them fail
  (the few exceptions expect a failing signature anyway).

**Error names and texts.** `scripts.json` → `errors`: 55 pairs `[name, text]`, from `script_error.cpp`. The names
are the ones Core's test file uses: the `SCRIPT_ERR_` suffix, except `SIG_NULLFAIL`, which the test file calls
`NULLFAIL`. Every failure the engine reports must be one of these names, and its text must match exactly.

**Flags.** `scripts.json` → `flags.order` lists Core's 21 script flags **in bit order** (bit 0 = `P2SH`). Use the
same names.
- **Consensus** (`flags.consensus`): `P2SH, DERSIG, NULLDUMMY, CHECKLOCKTIMEVERIFY, CHECKSEQUENCEVERIFY, WITNESS,
  TAPROOT`. Blocks use these once SegWit is active; before that (the upgrade story) only `P2SH, DERSIG,
  CHECKLOCKTIMEVERIFY, CHECKSEQUENCEVERIFY`.
- **Policy** (`flags.policy`): the 13 extra relay flags. The mempool uses block flags + policy. When SegWit is not
  active, also drop `CLEANSTACK` (Core only allows `CLEANSTACK` together with `P2SH` and `WITNESS`).

**Mempool codes** (Core v28/v29 style, kept so earlier results do not change):
- the spend fails with the block flags → `script-verify-failed`, `Input i failed script verification.` (as today);
- it passes with the block flags but fails with block + policy flags → **`non-mandatory-script-verify-flag`**,
  `Input i breaks a relay rule, not a consensus rule.`
So: check with relay flags; if that fails, check again with block flags to decide which code. In both cases the
try's `detail` is the Core text of the error from the failing check (relay flags for the policy case). Core v30+
merged both into one code, `mempool-script-verify-flag-failed`; say so in the README.

**Core's test harness** (`script_tests.cpp`, `transaction_utils.cpp`), to run the 1,284 rows:
- A row is `[script_sig, script_pub_key, flags, expected_error, comment?]`, optionally preceded by a witness array
  `[item hex …, amount in BTC]`. Rows with one string are comments; skip them (62 of the 1,346 entries).
- Crediting transaction: version 1, lock time 0, one input (32 zero bytes, index `0xffffffff`, script sig `00 00`,
  sequence `0xffffffff`), one output (amount, script pub key).
- Spending transaction: version 1, lock time 0, one input spending output 0 of the crediting one (the given script
  sig and witness, sequence `0xffffffff`), one output (same amount, empty script).
- Taproot rows: `#SCRIPT# <asm>` is a witness item parsed from text; `#CONTROLBLOCK#` is
  `[0xc0 | parity] || internalKey`; `0x51 0x20 #TAPROOTOUTPUT#` is the output for a one-leaf tree (leaf version
  `0xc0`, that script). The internal key is the x-coordinate of the generator point G (private key 1).
- Flag variations (Core does 256 per row): random flag sets from a seeded generator. A passing row must still pass
  with some of its flags **removed**; a failing row must still fail with extra flags **added**. Skip combinations
  that break the rules above (`CLEANSTACK` needs `P2SH` and `WITNESS`; `WITNESS` needs `P2SH`). Only pass/fail is
  compared, not the error.

**Text form** (`core_io.cpp`):
- `parseAsm` = Core's `ParseScript`: numbers −0xffffffff…0xffffffff are pushed as script numbers (`0`, `-1`,
  `1`…`16` become `OP_0`, `OP_1NEGATE`, `OP_1`…`OP_16`); `0x…` inserts raw bytes as they are; `'…'` pushes the
  text; opcode names work with or without `OP_`. Names are `GetOpName`'s, only from `OP_NOP` (0x61) up to
  `OP_NOP10` (0xb9) plus `OP_RESERVED`. So `OP_1`, `OP_0` and `CHECKSIGADD` do **not** parse (write numbers), and
  `NOP2` does not either (its name is `OP_CHECKLOCKTIMEVERIFY`). Anything else throws.
- `formatAsm` = `ScriptToAsmStr(script, false)`: pushes of up to 4 bytes print as numbers, longer pushes as hex,
  opcodes by `GetOpName`, and a broken push ends with `[error]`.
- `scripts.json` → `asm.format` and `asm.parse` are samples (a `null` result means it must throw); `opcodeNames`
  is Core's `GetOpName` table (113 opcodes; every other byte is `OP_UNKNOWN`).

**Story numbers.** Claude computed these with today's wallet, miner and node code and its own engine. Your code must
give the same numbers; if one differs, find out why and say so in your report. They are in `scripts.json` →
`story`.

## Settings
No new `ChainParams` field. The story uses `SIM_PARAMS` (fixed difficulty, regtest addresses, SegWit active). Fees in
the story are **exact amounts** (the `fee` option of `buildPayment`), not computed from a rate.

## What to build
A suggested layout; change it if the rules below need it, and say so.
- **`src/interpreter/`** (new folder; keep every file under 400 lines):
  - `flags.ts`: the 21 flag bits, `parseFlags('P2SH,WITNESS')`, `CONSENSUS_FLAGS`, `POLICY_FLAGS`,
    `blockFlags(witnessActive)`, `relayFlags(witnessActive)`.
  - `errors.ts`: the error name type and `scriptErrorText(name)`. The module holds its own table; tests compare it
    with the fixture.
  - `opcodes.ts`: opcode numbers, `opcodeName` (`GetOpName`), `readOp` (`GetOp`), `isOpSuccess`.
  - `asm.ts`: `parseAsm`, `formatAsm`.
  - `number.ts`: script numbers (`CScriptNum`: decode with "minimal" and a max size, encode), `castToBool`,
    `checkMinimalPush`.
  - `encoding.ts`: BIP 66 strict DER shape check, low-S check, hash type check, public key type checks, and a port
    of `ecdsa_signature_parse_der_lax`.
  - `checker.ts`: a `SignatureChecker` interface and `transactionChecker(tx, index, amount, spentOutputs)`:
    ECDSA with the legacy or SegWit v0 hash, Schnorr with the Taproot hash, and the lock checks (reuse
    `checkLockTimeVerify` / `checkSequenceVerify` logic from `src/timelock.ts`, returning false instead of throwing).
  - `eval.ts` (+ more files for groups of opcodes): `evalScript(stack, script, flags, checker, sigVersion, exec,
    trace?)`. `trace` is an optional callback called once per opcode read, with the position, the opcode, whether
    it was skipped, and copies of both stacks (for the playground's stepper).
  - `verify.ts`: `verifyScript(scriptSig, scriptPubKey, witness, flags, checker)` → `{ ok: true }` or
    `{ ok: false, error }`: P2SH, witness v0 (key hash and script hash), Taproot key path and script path
    (tapscript), pay-to-anchor, unknown witness versions.
- **`src/htlc.ts`**: `htlcScript({ hash, receiverPkh, senderPkh, expiry })` makes exactly this script (BIP 199 with
  SHA-256), using `scriptNumberPush` for the expiry:
  ```text
  OP_IF OP_SHA256 <32-byte hash> OP_EQUALVERIFY OP_DUP OP_HASH160 <receiver pkh>
  OP_ELSE <expiry> OP_CHECKLOCKTIMEVERIFY OP_DROP OP_DUP OP_HASH160 <sender pkh>
  OP_ENDIF OP_EQUALVERIFY OP_CHECKSIG
  ```
  Plus `claimWitness(sig, pubkey, secret, script)` = `[sig, pubkey, secret, 01, script]` and
  `refundWitness(sig, pubkey, script)` = `[sig, pubkey, <empty>, script]`. The coin is P2WSH (`p2wshAddress`).
- **`src/sim/htlc-data.ts`, `htlc-story.ts`** (`runHtlc()` and a step generator `htlcSteps()`, like the time-lock
  story) and, if useful, a generalised try helper shared with `timelock-tries.ts`.
- **`scripts/htlc.ts`** and `docs/htlc-results.json`, made the same way as `docs/timelock-results.json`.

## Small changes to existing code
1. `src/sighash.ts`:
   - `legacySighash` handles **every** hash type and `OP_CODESEPARATOR`, exactly like Core's `SignatureHash` for
     `SigVersion::BASE`: the hash type is written as 4 bytes (negative numbers as unsigned); the script code has
     every `OP_CODESEPARATOR` removed; `NONE`, `SINGLE` and `ANYONECANPAY` change the copied transaction; and
     `SINGLE` with no matching output returns the "bug" value `01 00…00` (32 bytes) instead of hashing.
     `FindAndDelete` is **not** part of the hash; the interpreter does it first, for legacy scripts only.
   - `segwitSighash` accepts any 32-bit hash type (`& 0x1f` picks `NONE`/`SINGLE`, `& 0x80` is `ANYONECANPAY`).
   - `taprootSigMsg` options gain `codeSeparatorPosition` (default `0xffffffff`), used for script-path spends.
   Existing callers and their results must not change.
2. `src/verify-input.ts`: `verifySpend(tx, index, prevout, options)` runs the engine. Options: `witness?`
   (default true), `prevouts?`, **`flags?`** (default: block flags) and **`policy?`** (relay flags, then the
   re-check described above). The result stays `{ ok: true }` or `{ ok: false, reason }` with the Core text as
   `reason`; a policy-only failure is marked so the mempool can pick its code. Keep the
   `Taproot needs every spent output` check before running the engine. `verifyInput` (the older API) uses block
   flags.
3. `src/verify-taproot.ts`: remove the fixed tapscript shapes; the engine runs any leaf. Keep or move what other
   code still uses (control block parsing, tweak check).
4. `src/sim/validate.ts`: `checkSpends(…, witnessActive, policy = false)`; with `policy` it returns
   `non-mandatory-script-verify-flag` for policy-only failures. `src/sim/mempool.ts` passes `policy = true`; block
   checks never do.
5. Remove code that only the old shape-matching verifier used. Keep `src/script.ts` helpers that other code uses.
6. Tests that expect the old verifier's own messages: change them to Core's text and keep what each test is about.
   Where a case is now **valid** under consensus rules (see "Changes on purpose"), test both sides: valid with
   block flags, refused with relay flags (with the Core text). List every changed assertion in your report
   (old → new). Known places: `test/verify-input.test.ts`, `test/segwit-errors.test.ts`,
   `test/taproot-errors.test.ts`, `test/timelock-tapscript.test.ts`, `test/sim-taproot.test.ts`.
7. `src/index.ts`, `scripts/play.ts` (`htlc` command, and in `tour`), `playground/main.ts` (section 12 and a nav
   link), `test/style.test.ts` (new files, the `interpreter/` folder and the `htlc-` prefixes), `README.md`,
   and a new **`THIRD_PARTY_NOTICES.md`** (below).

## Changes on purpose (old behaviour → Core's)
- An uncompressed public key in a SegWit spend: was refused; now **valid in blocks**, refused by the mempool
  (`WITNESS_PUBKEYTYPE`).
- Unknown witness versions (v2–v16) and unknown Taproot leaf versions: were refused; now **valid in blocks**
  (anyone can spend them, kept for future soft forks), refused by the mempool (`DISCOURAGE_UPGRADABLE_…`).
- Any tapscript leaf runs, not just the two milestone-12 shapes.
- Legacy spends may use any hash type and `OP_CODESEPARATOR`.
- `NULLDUMMY` is a consensus rule only once SegWit is active (it came with BIP 147).
- Error texts are Core's (for example `Script evaluated without error but finished with a false/empty top stack
  element` where the old code said `Invalid signature`).

## The story (`runHtlc`)
People: `keyFromWords('htlc alice')`, and the same for `bob`, `carol`, `miner` and `mallory`; P2WPKH regtest
addresses (in `story.people`). The miner mines every block to its own address.

**Setup.** The miner mines blocks 1–100. In block 101 its height-1 coinbase pays 200,000 sats twice to Alice and
twice to Bob, with `fundOutputs` at 10 sat/vB (fee 2,340; txid `e2b8e665…`).

**HTLCs.** Secrets: `secret1 = sha256(utf8('htlc payment 1 secret'))`, `secret2` likewise with `2`; each HTLC
locks to `sha256(secret)`. "Expiry N" means the refund branch works with lock time ≥ N, so the **first block for a
refund is N + 1**. Lock payments use `buildPayment` with `fee: 1600n`, paying the HTLC address with change to the
sender. HTLC spends are built by hand: version 2, one input, one output to the spender's address, `fee` 1,500 sats
(Mallory: 5,000). Claims use sequence `0xffffffff` and lock time 0; refunds use sequence `0xfffffffe` and the
given lock time. Signatures: `segwitSighash(tx, 0, htlcScript, amount, SIGHASH_ALL)`, `sign`, `encodeDER`, + `01`.

**Payment 1: the route works.**
- Block 102: Alice locks 100,000 for Bob, `AB1`, expiry 120.
- Block 103: Bob locks 99,000 for Carol, `BC1`, same hash, expiry 112. Bob keeps 1,000 as his routing fee.
- Tries at tip 103 (none of them is kept):
  - `Wrong secret` → `script-verify-failed`, detail `Script failed an OP_EQUALVERIFY operation`.
  - `Refund now (lock time 103)` → script fails: `Locktime requirement not satisfied`.
  - `Refund dated 112` → `non-final`: the script is fine, but the payment can only enter block 113.
  - `Branch flag 2 instead of 1` (`02` in place of `01`) → **`non-mandatory-script-verify-flag`**, detail
    `OP_IF/NOTIF argument must be minimal`.
  - `A miner mines the flag-2 claim` → **accepted** in a block (on a snapshot): `MINIMALIF` is only policy here.
  - `One extra witness item` (`01` added at the bottom) → script fails: `Stack size must be exactly one after
    execution` (in SegWit scripts this is consensus).
- Carol claims `BC1` with the secret (mempool). Then `Mallory copies the secret, pays 5,000 sats`: she copies the
  secret from the pending claim but signs with her own key → script fails on `OP_EQUALVERIFY`. (Her payment
  conflicts with Carol's, but the script check comes first.)
- Block 104: Carol's claim (`02a9bea5…`).
- Block 105: Bob **reads the secret from Carol's witness in block 104** (do it that way in code) and claims `AB1`.

**Payment 2: Carol is offline; both refund.**
- Block 106: Alice locks 50,000 for Bob, `AB2`, expiry 116. Block 107: Bob locks 49,500 for Carol, `BC2`,
  expiry 111. Blocks 108–110 are empty.
- At tip 110: `Refund dated 111, one block early` → `non-final`. Block 111 is empty.
- At tip 111: `Carol claims late, before Bob refunds` → **accepted** (snapshot). Both are valid now: whoever is
  mined first wins. Bob sends his refund (lock time 111); block 112 contains it.
- At tip 112: `Carol claims after the refund` → `bad-txns-inputs-missingorspent`;
  `Alice refunds now (lock time 112)` → script fails: `Locktime requirement not satisfied`;
  `Alice uses a final sequence` (lock time 116, sequence `0xffffffff`) → the same script error.
- Blocks 113–116 are empty. Block 117: Alice's refund (lock time 116).
- **Why the expiries shrink along the route:** Bob's own refund (from block 112) comes **before** Alice's (from
  block 117). If Carol claims at the last moment, Bob still has blocks 112–116 to claim from Alice with the
  revealed secret. If Bob's expiry were later than Alice's, he could lose both coins. Say this in the playground.

**Final state:** height 117, tip hash `0048949e…` (full value in the fixture). Balances: Alice 295,300; Bob 394,800;
Carol 97,500; Mallory 0.

**Fixture layout** (`story`): `payments` rows are `[name, txid, vsize, weight, fee, fee rate, output values,
witness item sizes]`; `blocks` rows are `[height, first 12 hex digits of each non-coinbase txid, fees, label]`;
`tries` rows are `[label, tip height, code, reason, detail, txid, vsize, weight, fee]`; `htlcs` has each HTLC's
secret, hash, script hex, address, expiry and amount; `trace` has the stepper numbers for Carol's claim and Bob's
refund (17 steps each, which steps are skipped, the stack size after each step, the final stack `[01]`).

## The traps (get these right, and say in comments where they matter)
1. **The txid does not cover the witness.** `Wrong secret`, `Branch flag 2`, `One extra witness item` and Carol's
   real claim all have the **same txid** (`02a9bea5…`); only the wtxid differs. Show this on the page.
2. CLTV fails when the spending input's sequence is `0xffffffff`, even if the lock time is high enough.
3. `MINIMALIF` is policy for SegWit v0 scripts but **consensus** inside tapscript. `CLEANSTACK` is consensus
   inside witness scripts but policy for P2SH and legacy.
4. Opcodes are read even in a branch that is not taken: `OP_VERIF`/`OP_VERNOTIF` and disabled opcodes (`OP_CAT`,
   `OP_MUL`, …) fail there too; `OP_IF`…`OP_ENDIF` are always processed; non-push opcodes above `OP_16` count
   toward the 201-opcode limit even when skipped. `OP_RESERVED` counts as a push for `IsPushOnly`.
5. Script numbers: at most 4 bytes for arithmetic (5 for CLTV/CSV); negative zero; "minimal" only under
   `MINIMALDATA`. Pushes over 520 bytes fail; scripts over 10,000 bytes fail (not in tapscript); stack +
   alt-stack over 1,000 items fail.
6. ECDSA: Core parses signatures **laxly** (`ecdsa_signature_parse_der_lax`) and accepts a high S when `LOW_S` is
   off; public keys may be "hybrid" (`06`/`07`) unless `STRICTENC`. Do this inside the interpreter only; leave
   `decodeDER` and `decodePoint` strict for the rest of the project.
7. `FindAndDelete` removes the signature push from the legacy script code before hashing (an empty signature
   deletes `OP_0`s). With `CONST_SCRIPTCODE`, finding it is an error instead (`SIG_FINDANDDELETE`).
8. P2SH: the script sig must be push-only; the redeem script runs on a **copy** of the stack. Witness checks:
   `WITNESS_MALLEATED`, `WITNESS_MALLEATED_P2SH`, `WITNESS_UNEXPECTED`.
9. Tapscript: `OP_SUCCESS` opcodes are found by a scan **before** anything runs; `OP_CHECKSIGADD`; an empty
   signature is "false", not an error; the signature budget is the witness size + 50, minus 50 per non-empty
   signature; `CHECKMULTISIG` is not allowed; an annex (last item starting `0x50`) is removed and hashed.
10. `NULLFAIL`: under policy, a failed signature check must use an empty signature. `NULLDUMMY`: the extra
    `CHECKMULTISIG` item must be empty.

## Tests (write first, watch them fail, then implement)
1. Core's script tests: all 1,284 rows → the exact error name (`OK` for passing rows). Then 16 seeded flag
   variations per row as described above (pass/fail only). Report the run time.
2. `core-sighash.json`: all 500 vectors through `legacySighash`, exact (the expected hash is printed in reverse
   byte order, like a txid).
3. Tables: `errors`, `opcodeNames`, `flags` and `asm` from `scripts.json` match the modules exactly.
4. Unit tests for script numbers, minimal pushes, signature and key encodings, `castToBool`, `readOp` at every
   push size, and each trap above (one small script each).
5. The changed old tests (Small changes 6) and the "Changes on purpose" cases, with block flags and relay flags.
6. `htlcScript` gives the four scripts in `story.htlcs` byte for byte; claim/refund witnesses have the sizes in
   `story.payments`.
7. The story: every step, number and try above; the final height, tip hash and balances.
8. The stepper trace for Carol's claim and Bob's refund equals `story.trace`.
9. Milestones 8–12: `docs/simulation-results.json`, `upgrade-results.json`, `difficulty-results.json`,
   `taproot-results.json` and `timelock-results.json` stay **byte-identical**, and their tests still pass.
10. Speed: `runHtlc()` under 5 s in Node; `htlcSteps()` yields during setup; a browser-hash run like
    `test/sim-taproot-browser.test.ts`.

## Show it off
- **CLI:** `npm run play -- htlc` prints each step in a few lines: heights, payments with vB, fee and rate, block
  contents, and each try with its code, reason and detail. No internal flag numbers.
- **New playground experiment "12 · Scripts and HTLCs":**
  - **Start** runs the story with progress, pulling steps between animation frames, as section 11 does.
  - **The route:** Alice → Bob → Carol with the amounts, the shared hash, and each expiry, in text as well as colour.
  - **The script stepper:** pick a spend (Carol's claim, Bob's refund, and the failing tries). Show the script in
    text form with the current opcode marked, skipped opcodes marked in text (not only grey), and the stack (top
    first). Buttons: Back, Step, Run, Reset; they work with the keyboard. For a failing try it stops at the
    failing opcode and shows Core's text. The trace comes from the same `evalScript`, not a copy of the logic.
  - **The sandbox:** two text boxes (unlocking script, locking script) in the `parseAsm` form, a choice between
    block rules and relay rules, and Run. There are no real signatures here: signature checks fail and lock checks
    fail; say so next to the boxes. Show the result, the error text, and the step list. Parse errors show a short
    message. Limit each box to 10,000 characters. Put user text on the page with `textContent` only.
  - **The timeline:** heights 101–117 with the locks, claims, refunds and both expiries; the "why expiries
    shrink" sentence.
  - **Tries:** as in section 11, with ✓ or ✗, code, reason and detail; one line saying that four tries share the
    claim's txid. The list must wrap on a phone.
  - **Accessibility:** update the live region only when the step changes or the setup ends; the stepper announces
    the current opcode and stack size.
  - **Limits:** one short line per step (15 words or fewer); keyboard and reduced motion work; no sideways scroll at
    375 px; playground JS stays under **100 kB gzip** in total. If it cannot fit, say so in the report; do not
    remove features or minify by hand.
- **README:** row 13 ("Script engine and HTLCs: Core's interpreter, relay rules, hash-time-locked payments" —
  proof: "all 1,284 Core script test rows, 500 Core signature-hash vectors, full HTLC route story test"); Status
  and "Play with it"; remove limits that no longer hold (fixed script shapes, `SIGHASH_ALL` only, no
  `OP_CODESEPARATOR`); add the new limits below; say that the interpreter is translated from Bitcoin Core and link
  `THIRD_PARTY_NOTICES.md`.
- **`THIRD_PARTY_NOTICES.md`:** Bitcoin Core's MIT licence text, copied exactly from `.core-ref/COPYING`; which
  project files are translated from which Core files; and that `test/fixtures/core-script-tests.json` and
  `core-sighash.json` are Core's files, unchanged.

## Not in scope (do not build; list it in the README)
- Signature-operation (sigop) counting and its block limit; sigop-adjusted vsize.
- Core's script cache and signature cache; parallel script checks.
- Other policy checks outside the interpreter: standard output types, `scriptSig` size and push-only rules for
  relay, witness size limits per type, dust from new output types.
- Lightning itself: channels, onion routing, penalty transactions, invoices. The story only shows the HTLC script.
- Core v30+'s single `mempool-script-verify-flag-failed` code (this model keeps the v28/v29 pair).
- Activation heights of P2SH, BIP 66, BIP 147: they are always on here, as in Core today.
- Everything still listed under milestones 8–12's limits.

## Rules
- Do not edit the fixtures or `.core-ref/`. Do not copy `.core-ref/` files into the repository; translate them.
  Change existing code **only** as listed in "Small changes to existing code".
- Files under 400 lines; functions under 50 lines; no `console` in `src/`; no `any`; immutable data. One exception
  is allowed: inside `evalScript` the two stacks may be local mutable arrays (as in Core) if that is much clearer.
  They must never escape: copy what you hand out (the trace, the result) and do not change the caller's arrays.
  Say in a comment why.
- New files obey the 110-character limit and are added to `test/style.test.ts`.
- New `src/` code imports hashing only from `src/hash.ts`, so the browser build keeps working.
- Coverage stays at 80% or more **per file**.
- In your report, link files with relative paths only (for example `docs/htlc-results.json`), never a full path
  on this computer.

## When you finish
Run `npm run typecheck`, `npm test`, `npm run coverage` and `npm run playground:build`. Report:
- the files you added, changed and removed;
- the test count, results and coverage;
- the JS bundle size;
- how long `runHtlc()` and the Core script tests take in Node;
- the real numbers: every txid, vB, weight and fee above, each block's contents, the HTLC addresses, and each try's
  code, reason and detail;
- every changed old assertion (old → new);
- confirmation that milestones 8–12's results files are byte-identical;
- anything you were unsure about, and any place where you did not follow Core exactly.

You cannot see the page, so say so. Do not claim something passed unless you ran it.
