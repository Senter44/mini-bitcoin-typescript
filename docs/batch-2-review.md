# Batch 2 review — Claude (Opus 5.5), 2026-12-10

Built by Codex (gpt-6-astra, high) from `batch-2-brief.md`. Codex's own report: `batch-2-codex-report.md`.

## Verdict: **Approved**, after the reviewer added one test. Milestones 3–5 done, so all five milestones are done.

## What I checked myself (not taken from Codex's report)
| Check | Result |
|---|---|
| `npm run typecheck` | Pass |
| `npm test` | 333 / 333 pass, 8 files |
| `npm run coverage` | Statements 97.92% · Branches 97.50% · Functions 100% · Lines 99.13%, now enforced **per file** |
| Fixtures untouched and still genuine | Re-hashed after Codex ran: 4/4 block hashes and 11/11 txids match |
| Read every new file in `src/` and `test/` | Done (notes below) |
| `any`, `console`, or noble in `src/` | None |
| README links to the bitcoin-ecc pages | All three files exist |
| Changes outside the new files | `keys.ts` and `ecdsa.test.ts`: the two batch-1 follow-ups, done as asked. `vitest.config.ts`: added `perFile: true`, which is stricter and matches the brief's "≥ 80% for all files", so accepted. `README.md`: Status and How it works sections. |

## Mutation test (16 deliberate bugs: do the tests notice?)
| Deliberate bug | Failing tests |
|---|---|
| Merkle tree does not duplicate the odd last hash | 2 |
| txid shown without byte reversal | 14 |
| Proof of work reads the hash big-endian | 4 |
| **Proof of work ignores the mainnet limit** | **0 at first, now 1** (see the fix below) |
| `bitsToTarget` accepts negative targets | 1 |
| `parseBlock` accepts trailing bytes | 1 |
| Sighash keeps the other inputs' scriptSigs | 3 |
| Sighash leaves this input's script empty | 4 |
| Hash type appended as 1 byte instead of 4 | 4 |
| Sighash digest reversed before ECDSA | 4 |
| P2PKH skips the hash160(pubkey) check | 1 |
| Previous-transaction txid not checked | 1 |
| Non-canonical CompactSize accepted | 3 |
| SegWit guard removed | 1 |
| Version read as unsigned | 1 |
| PUSHDATA2 length read big-endian | 2 |

**The fix:** the existing limit tests change the header's `bits`, and that changes the header hash. Those headers
fail proof of work on the hash alone, so the limit check could be deleted and nothing noticed. That matters more than
the batch-1 survivor, because without the limit a header with a trivially easy target passes. I added a case using
bits `0x2100ffff`: the test first asserts the new hash meets that easy target, then that `checkProofOfWork` still
says false. Only the limit can produce that result. It is in `test/blocks-transactions.test.ts` and is marked as
reviewer-added. Re-running the mutation now fails 1 test. `src/` is byte-identical to Codex's version.

## Correctness notes (all good)
- **Byte order** is handled correctly in all three places. Reversal happens only for display, in `txid()` and
  `blockHash()`. The outpoint comparison reverses the stored internal-order bytes. Proof of work reads the digest
  as a little-endian number.
- **Legacy sighash.** It empties every other scriptSig, puts the previous output's script in this input, appends the
  hash type as 4 bytes, and passes the digest to `verify` unchanged. A test shows that SIGHASH_ALL covers the version,
  the locktime, the other outpoints, the sequences and the output scripts.
- **OP_CODESEPARATOR** is detected by parsing the script, so an `0xab` byte inside pushed data is not mistaken for it.
- **`bitsToTarget`** follows Bitcoin Core's `SetCompact` exactly, including its negative and overflow rules.
- **Mainnet limit.** Codex uses `0xffff·2^208`, which is the target of bits `0x1d00ffff`. Core's `powLimit` is
  `2^224 − 1`. The numbers differ, but they reject exactly the same compact targets:
  - with exponent `0x1d`, a mantissa up to `0xffff` gives at most `0xffff·2^208`, and `0x10000` already exceeds
    `2^224 − 1`;
  - exponent `0x1e` allows a mantissa of at most `0xff`;
  - the largest value with exponent `0x1c` is `0x7fffff·2^200`, which is below both limits.
- **Bounded reads.** Counts are checked against the remaining bytes before anything is allocated (minimum sizes:
  41 bytes per input, 9 per output, 10 per transaction).
- **Historic signatures.** All 8 real 2010 signatures pass the strict BIP 66 DER decoder, so no lax decoder was needed.
- **Immutability.** Parsed objects are frozen and byte fields are returned as copies. A test zeroes the source
  buffer, tampers with the returned bytes, and checks that the transaction still re-serializes identically.

## Small things for later (no need to fix now)
1. Add a comment explaining why `0xffff·2^208` is equivalent to Core's `powLimit`, or use Core's literal value.
2. `transaction.ts` `concatParts` duplicates `writer.ts` `concat`. One helper that takes an array would cover both.
3. In `verify-input.ts` (lines 20–23), the second push check exists only so TypeScript can narrow the type. A
   type-guard filter would remove the dead branch.
4. The merkle duplicate-last rule has a known weakness (CVE-2012-2459): two different transaction lists can give
   the same root. Worth a comment and a test as a learning point.
5. The "missing signature" branch in `verifyInput` (line 29) is untested. An empty PUSHDATA1 (`4c00`) reaches it.
6. The CI workflow has never run. It needs a commit and a GitHub remote.

## Finish line (from README)
- Milestones 1–5: ✅ done.
- README diagram (bytes → transaction → signature check): ✅ done.
- Links to the bitcoin-ecc pages: ✅ done.
- **Public repo with green CI: not done.** This is the owner's call: it needs a first commit, a GitHub repo and a push.
