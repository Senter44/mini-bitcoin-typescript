# Milestone 6 brief for Codex: addresses and private-key formats

You are Codex, building milestone 6. Afterwards Claude will read every file, run the tests, mutation-test them, and try
the page in a real browser. Before you start, read:
- `README.md`;
- `docs/batch-2-review.md` and `docs/playground-review.md`;
- the existing `src/`, `playground/` and `scripts/`.

Work only inside this folder. There is no network access; do not install packages.

## Goal
Turn keys and scripts into the strings people actually see, and back again:
- legacy `1…` and `3…` addresses (**Base58Check**);
- private keys as **WIF**;
- SegWit `bc1q…` and Taproot `bc1p…` addresses (**Bech32 / Bech32m**, BIP 173 / BIP 350).

Everything is checked against Bitcoin Core's own test data, the BIPs' official vectors, and real mainnet outputs.
Encoding a witness *address* is in scope. Parsing SegWit *transactions*, and Taproot key tweaking, are not: they come
later.

## Fixture (downloaded and checked by Claude; do not edit)
`test/fixtures/addresses.json` was made by `scripts/fetch-address-vectors.mjs` (for reference only; don't run it).

| Field | What it holds |
|---|---|
| `base58` | Bitcoin Core `base58_encode_decode.json`: `[hex, base58]` pairs |
| `keyIoValid` | Core `key_io_valid.json`: `[string, hex, { chain, isPrivkey, isCompressed?, tryCaseFlip? }]`. For addresses, `hex` is the scriptPubKey; for private keys it is the 32-byte key |
| `keyIoInvalid` | Core `key_io_invalid.json`: `[string]` that must be rejected as an address **and** as a WIF key, on every chain |
| `bech32`, `bech32m` | BIP 173 / BIP 350 checksum-level vectors: `valid: string[]`, `invalid: { string, reason }[]`. Some invalid strings contain the characters 0x20, 0x7F, 0x80 or 0xFF |
| `segwit` | BIP 350's address list: `valid: { address, scriptPubKey }[]`, `invalid: { address, reason }[]` |
| `mainnetOutputs` | Every output of the fixture transactions (genesis coinbase, the three spends, and every previous tx), with the `address` mempool.space reports (`null` for P2PK) |

Core's chain names map onto three networks:
- `main` → `mainnet`;
- `testnet4` and `signet` → `testnet`;
- `regtest` → `regtest`.

## What to build (in `src/`)
| File | Contents |
|---|---|
| `base58.ts` | `base58Encode(bytes)` and `base58Decode(string)`: each leading zero byte ↔ a leading `1`; reject any character outside the alphabet, including `0 O I l` and whitespace. `base58CheckEncode(payload)` and `base58CheckDecode(string)`: the checksum is the first 4 bytes of `hash256(payload)`; throw on a bad checksum or a too-short input. |
| `bech32.ts` | Generic BIP 173 / 350 codec, kept separate from addresses: `bech32Encode(hrp, words, variant)` and `bech32Decode(string)` → `{ hrp, words, variant }`, with `variant` either `'bech32'` (constant 1) or `'bech32m'` (constant `0x2bc830a3`). Also `convertBits(data, fromBits, toBits, pad)`. |
| `address.ts` | `NETWORKS`, the `Address` union, encode/decode both ways, scriptPubKey conversion, and helpers (details below) |
| `wif.ts` | `encodeWif(d, { compressed, network })` and `decodeWif(string, network)` → `{ privateKey: bigint, compressed }` (details below) |
| `index.ts` | Export the new API |

**Bech32 rules:**
- total length is at most 90 characters;
- the HRP is 1–83 characters, each code 33–126;
- **no mixed case**; lowercase the string after checking, and use the lowercase HRP in the checksum;
- the **last** `1` is the separator;
- data characters come from `qpzry9x8gf2tvdw0s3jn54khce6mua7l`;
- there must be at least 6 checksum characters;
- `convertBits` is strict: when converting 5→8 without padding, leftover padding must be at most 4 bits and all zero.

**`address.ts` details:**
- `NETWORKS`:

  | Network | P2PKH | P2SH | WIF | HRP |
  |---|---|---|---|---|
  | `mainnet` | `0x00` | `0x05` | `0x80` | `bc` |
  | `testnet` | `0x6f` | `0xc4` | `0xef` | `tb` |
  | `regtest` | `0x6f` | `0xc4` | `0xef` | `bcrt` |
- `Address` is an immutable discriminated union:
  - `{ type: 'p2pkh', hash }` (20 bytes);
  - `{ type: 'p2sh', hash }` (20 bytes);
  - `{ type: 'witness', version, program }` (version 0–16, program 2–40 bytes).
- `encodeAddress(address, network)` and `decodeAddress(string, network)`. Decoding throws a clear error otherwise, including for another network's prefix or HRP.
- `addressToScriptPubKey(address)`, and `scriptPubKeyToAddress(script)` → `Address | null`:
  - P2PKH: `76 a9 14 <20> 88 ac`;
  - P2SH: `a9 14 <20> 87`;
  - witness: `OP_0` or `OP_1`–`OP_16`, followed by a single 2–40-byte push;
  - `null` for P2PK and for anything else.
- Helpers:
  - `p2pkhAddress(publicKeyBytes, network)`;
  - `p2shAddress(redeemScript, network)`;
  - `p2wpkhAddress(compressedKey, network)`, which rejects uncompressed keys (BIP 143);
  - `p2wshAddress(witnessScript, network)`.
- Witness rules: v0 needs a 20- or 32-byte program **and** Bech32; v1–v16 need **Bech32m**; anything else is rejected.

**`wif.ts` details:**
- The payload is the version byte + the 32-byte key (+ `0x01` if compressed).
- Reject:
  - keys outside 1 … n−1;
  - a wrong version byte or length;
  - a final byte other than `0x01` on a 34-byte payload.

## The traps (get these right, and say in comments where they matter)
1. **Leading zeros.** Base58 is a number in base 58, so leading zero bytes vanish unless they are encoded as `1`s.
   That is why every mainnet P2PKH address starts with `1`.
2. **One key, two addresses.** The P2PKH hash is `hash160` of the *encoded* public key. The compressed and uncompressed
   encodings of the same key give different addresses. 2009–2010 keys are uncompressed.
3. **Bech32 vs Bech32m.** The variant is chosen by the witness version. A v0 address with a Bech32m checksum, or a v1+
   address with a Bech32 checksum, is invalid. No string is valid in both.
4. **Case.** All-uppercase Bech32 strings are valid (QR codes use them); mixed case is not. Always *encode* lowercase.
5. **P2PK has no address.** Explorers often show the key's P2PKH address instead. Label that clearly when you do.

## Tests (write first, watch them fail, then implement)
1. **Base58:** every Core pair, both directions.
2. **Core `keyIoValid`, all 70 entries.** For an **address**:
   - `addressToScriptPubKey(decodeAddress(string, network))` equals `hex`;
   - `encodeAddress(scriptPubKeyToAddress(hex), network)` equals the string;
   - if `tryCaseFlip` is set, the case-flipped string decodes to the same script.

   For a **private key**:
   - `decodeWif` gives `hex` and the right `isCompressed`;
   - `encodeWif` gives back the string.

   In both cases, check that the string is rejected by the *other* decoder.
3. **Core `keyIoInvalid`, all 70.** `decodeAddress` and `decodeWif` both throw on all three networks.
4. **BIP checksum vectors.** Each `bech32.valid` string decodes with variant `'bech32'`, and each `bech32m.valid` string
   with `'bech32m'`. Re-encoding gives the lowercase string. Every `invalid` string throws.
5. **BIP 350 segwit list:**
   - a valid address gives its `scriptPubKey` on its network (`bc` → mainnet, `tb` → testnet), and re-encodes to the
     lowercase input;
   - every invalid address throws on all three networks.
6. **Real mainnet.**
   - Every `mainnetOutputs` entry: `scriptPubKeyToAddress` + `encodeAddress` gives the reported address, or `null`
     where the API reports none.
   - Every P2PKH input in `spends.json`: `p2pkhAddress(the pubkey in its scriptSig)` equals the address of the output
     it spends.
   - The famous P2PK keys, as P2PKH addresses:
     - genesis coinbase key → `1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa`;
     - `f4184fc5…` output 0 (Hal Finney) → `1Q2TWHE3GMdB6BZKafqwxXtWAWgFt5Jvm3`;
     - `f4184fc5…` output 1 (Satoshi) → `12cbQLTFMXRnSzktFkuoG3eHoMeFtpTu3S`.
7. **Private key 1** (checked independently by Claude):
   - compressed P2PKH `1BgGZ9tcN4rm9KBzDn7KprQz87SZ26SAMH`;
   - uncompressed P2PKH `1EHNa6Q4Jz2uvNExL497mE43ikXhwF6kZm`;
   - WIF `KwDiBf89QgGbjEhKnhXJuH7LrciVrZi3qYjgd9M7rFU73sVHnoWn` (compressed) and
     `5HpHagT65TZzG1PH3CSu63k8DbpvD8s5ip4nEB3kEsreAnchuDf` (uncompressed);
   - P2WPKH `bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4`. Its program `751e76e8…` is `hash160` of the compressed key,
     which is why BIP 173's first example is key 1.
8. **Round trips and edges:**
   - WIF for d = 1, n−1 and 50 seeded random keys, with both flags, on every network;
   - d = 0 and d = n are rejected;
   - p2wpkh of an uncompressed key is rejected;
   - a flipped Base58 character or a Bech32 typo is caught;
   - a mainnet address is rejected on testnet, and the reverse.
9. Coverage ≥ 80% per file (`npm run coverage`).

## Show it off
- **CLI** (`scripts/playground.ts`):
  - `play keys` adds the P2PKH and P2WPKH addresses and the compressed WIF, labelled "toy key: never fund it";
  - `play genesis` adds Satoshi's key as a P2PKH address (`1A1z…`), labelled as the explorer convention;
  - `play tx` prints each output's address, or "P2PK (no address; key's P2PKH form: …)".
- **Playground, Keys section:** show the legacy and SegWit addresses for the current key. Show the WIF next to the
  existing warning.
- **Playground, Transaction section:** each scriptPubKey detail ends with its address (or the P2PK note above).
- **Playground, new "Experiment 06: Read an address" section:**
  - a text box that decodes any address on all three networks and shows network, type, witness version,
    hash/program, the scriptPubKey bytes, and which checksum (Base58Check / Bech32 / Bech32m) it uses;
  - a clear error for bad input, and a caught typo shown as "✗ checksum does not match";
  - preset buttons: Satoshi's genesis address, Hal Finney's, `bc1qw508d6…` (key 1) and `bc1p0xlxvlhe…` (BIP 350's
    Taproot example);
  - keep the logic in `playground/lib/` (tested), keep the UI thin, and add it to the nav;
  - keep the page offline, with no `innerHTML`, and keep the existing styles.
- **README:** update Status, "Play with it", and the milestone 6 row's "Proof it works".

## Rules
- Do not edit the fixtures, or existing behaviour in `src/` (only add). All existing tests must keep passing.
- Files under 400 lines; functions under 50 lines; no `console` in `src/`; no `any`; immutable data.
- Every new file obeys the 110-character line limit. Add the new `src/` files and new test files to
  `test/style.test.ts`.

## When you finish
Run `npm run typecheck`, `npm test`, `npm run coverage` and `npm run playground:build`. Report:
- the files you added or changed;
- the test count, results and coverage;
- any vector that surprised you;
- anything you were unsure about.

You cannot see the page, so say so. Do not claim something passed unless you ran it.
