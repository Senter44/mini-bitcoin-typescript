# Milestone 6 review (addresses): Claude (Opus 5.5), 2026-12-10

Built by Codex (gpt-6-astra) from `addresses-brief.md`; its report is `addresses-codex-report.md`.

## Verdict: **Approved**, after two small reviewer additions (one test, one clearer error message)

## Test data (fetched and checked by Claude before Codex started)
`test/fixtures/addresses.json` is made by `scripts/fetch-address-vectors.mjs` and holds:
- Bitcoin Core's `key_io_valid` (70 entries), `key_io_invalid` (70) and `base58_encode_decode` (21);
- BIP 173 / 350: 7 + 12 Bech32 strings, 7 + 14 Bech32m strings, and 8 + 15 SegWit addresses. They are parsed from
  the BIP text, and the counts match the BIPs;
- 20 real mainnet outputs with the addresses mempool.space reports. All 15 P2PKH addresses match an independent
  encoder I wrote, and the three famous P2PK keys give `1A1zP1…`, `1Q2TWHE…` and `12cbQLTF…`.

## What I checked myself
| Check | Result |
|---|---|
| `npm run typecheck` | Pass |
| `npm test` | 1,202 / 1,202 pass, 16 files (+302 from Codex, +2 from the reviewer) |
| `npm run coverage` | 99.02 / 98.30 / 100 / 99.60%; the four new `src/` files are at 100% |
| `npm run playground:build` | JS 69.2 kB (26.5 kB gzip) |
| Existing `src/` | Unchanged except four `export *` lines in `index.ts`; fixtures identical |
| `innerHTML`, `eval`, `console`, `any` | None |
| Read every new file | Done (notes below) |
| CLI `play keys / genesis / tx` | Correct. The toy key's P2PKH addresses and WIF match my independent encoder |

**Code notes:**
- `base58.ts` and `bech32.ts` follow the reference algorithms:
  - leading zeros;
  - HRP 1–83 printable characters;
  - no mixed case;
  - the last `1` is the separator;
  - strict `convertBits` padding;
  - an ASCII check *before* lowercasing, which closes a Unicode case-folding loophole that Codex found and tested.
- `address.ts`:
  - the witness version picks Bech32 or Bech32m;
  - v0 programs must be 20 or 32 bytes;
  - the HRP or version byte must match the network;
  - P2PK correctly has no address;
  - an `Address` returns copies of its bytes, so callers cannot change it.
- `wif.ts` checks the key range 1…n−1, the version byte and the `0x01` marker.

## Mutation test (21 deliberate bugs, one at a time, then restored)
| Deliberate bug | Failing tests |
|---|---|
| Base58: leading zero bytes dropped on encode | 39 |
| Base58: leading `1`s not decoded as zero bytes | 14 |
| Base58Check: checksum ignored | 3 |
| Bech32m constant off by one | 29 |
| Bech32: mixed case accepted | 5 |
| Bech32: non-ASCII guard removed | 1 |
| **Bech32: 91 characters allowed** | **0 at first, now 1**: see fix 1 |
| convertBits: over-long padding allowed | 2 |
| convertBits: non-zero padding allowed | 5 |
| Witness: checksum variant not checked | 17 |
| Witness: v0 length rule removed | 5 |
| Witness: HRP not checked against network | 4 |
| Witness: `OP_n` off by one in scriptPubKey | 23 |
| P2SH: trailing `OP_EQUAL` not checked | 1 |
| Legacy: P2SH decoded as P2PKH | 14 |
| P2WPKH: uncompressed key accepted | 1 |
| WIF: compression marker not checked | 4 |
| WIF: key n accepted | 1 |
| WIF: network version not checked | 5 |
| Playground: typo not labelled as a checksum error | 1 |
| Playground: P2PK key sliced wrong | 6 |

## Browser test (production build)
| What | Result |
|---|---|
| New "Read an address" section | In the nav. All 4 presets decode: genesis hash `62e907b1…`, Hal's `fc916f21…`, key 1 `751e76e8…` (Bech32), Taproot v1 `79be667e…` (Bech32m) |
| Typos | One changed character in a Base58 or a Bech32 address → "✗ checksum does not match" |
| Other cases | Uppercase Bech32 accepted. A testnet address is reported valid on testnet *and* regtest (shared prefixes, explained on the page). A v0 address with a Bech32m checksum gives "Wrong checksum variant…" |
| Keys panel | "mini bitcoin" shows `1NdCqcmv…`, `1EJGSuvR…`, `bc1qa5eh…`, and WIF `L4MAtYim…` under a "Toy key: never fund it" warning |
| Transaction panel | Hal's and Satoshi's outputs read "P2PK (no address; key's P2PKH form: …)"; transaction 3 reads `14xb2HAT…`, matching mempool.space |
| Phone, 375 px | Page exactly 375 px wide, nothing overflows (including the 64-character Taproot program) |
| Console | No errors |

## Reviewer additions
1. **Untested 90-character limit.** BIP 173's over-long vector also has an 84-character prefix, so the prefix check
   rejected it before the length check ran. I added a test in `test/address-codecs.test.ts`:
   - a 91-character string with a valid checksum and a 2-character prefix must be rejected;
   - the 90-character one must be accepted.

   Both strings were built with my own independent checksum code. The deliberate bug now fails 1 test.
2. **Unclear error for unknown prefixes.** A well-formed Bech32 string with another prefix fell through to the Base58
   decoder, so BIP 350's `tc1…` example read "Invalid Base58 character". `readAddress` in
   `playground/lib/addresses.ts` now says `"tc" is not a Bitcoin address prefix (expected bc, tb or bcrt)`.
   It was written test first, the test fails when the fix is removed, and it was re-checked in the browser.
   The library's `decodeAddress` still throws, just with the less helpful message. That is acceptable, because the
   page is where people read errors.

## For a later pass (no need to fix now)
1. `decodeAddress` could give the same clear prefix error itself, so library users get it too.
2. The Read-an-address presets use the `tabs` class without tab semantics. They work as plain buttons, but a neutral
   class name would be clearer.
3. Still open from before:
   - screen readers, Firefox and Safari, and a real phone have not been tested;
   - the batch-2 follow-ups (see `batch-2-review.md`).
4. Next milestone: SegWit transaction parsing (marker/flag, witness data, wtxid) and BIP 143 sighash. The witness
   addresses from this milestone are ready for it.
