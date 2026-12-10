import {
  NETWORKS, decodeAddress, addressToScriptPubKey, bytesToHex, scriptPubKeyToAddress,
  encodeAddress, isP2PK, p2pkhAddress, p2wpkhAddress, encodePoint, publicKeyFromPrivate, encodeWif,
  bech32Decode,
} from '../../src/index.js';
import type { Network, Address } from '../../src/index.js';

export const ADDRESS_PRESETS = Object.freeze([
  Object.freeze({ label: "Satoshi's genesis", address: '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa' }),
  Object.freeze({ label: 'Hal Finney', address: '1Q2TWHE3GMdB6BZKafqwxXtWAWgFt5Jvm3' }),
  Object.freeze({ label: 'Key 1 (SegWit)', address: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4' }),
  Object.freeze({
    label: 'BIP 350 (Taproot)', address: 'bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0',
  }),
]);

export type AddressDetails = Readonly<{
  network: Network;
  type: Address['type'];
  version: number | null;
  payload: string;
  scriptPubKey: string;
  checksum: 'Base58Check' | 'Bech32' | 'Bech32m';
}>;
export type AddressReading = Readonly<{ ok: true; matches: readonly AddressDetails[] }>
  | Readonly<{ ok: false; error: string }>;

function details(address: Address, network: Network): AddressDetails {
  const witness = address.type === 'witness';
  return Object.freeze({
    network, type: address.type,
    version: witness ? address.version : null,
    payload: bytesToHex(witness ? address.program : address.hash),
    scriptPubKey: bytesToHex(addressToScriptPubKey(address)),
    checksum: witness ? address.version === 0 ? 'Bech32' : 'Bech32m' : 'Base58Check',
  });
}

// Reviewer fix: a well-formed Bech32 string with another prefix (e.g. BIP 350's tc1…) fell through to the
// Base58 decoder and read "Invalid Base58 character". Name the prefix instead.
function unknownPrefix(encoded: string): string | null {
  let hrp: string;
  try {
    hrp = bech32Decode(encoded).hrp;
  } catch {
    return null; // Not Bech32 at all: decodeAddress's own error is the useful one.
  }
  const known: readonly string[] = Object.values(NETWORKS).map(network => network.hrp);
  if (known.includes(hrp)) return null;
  const expected = `${known.slice(0, -1).join(', ')} or ${known.at(-1)}`;
  return `"${hrp}" is not a Bitcoin address prefix (expected ${expected})`;
}

export function readAddress(encoded: string): AddressReading {
  if (encoded.length === 0) return Object.freeze({ ok: false, error: 'Enter a Bitcoin address' });
  const prefixError = unknownPrefix(encoded);
  if (prefixError !== null) return Object.freeze({ ok: false, error: prefixError });
  const matches: AddressDetails[] = [];
  const errors: string[] = [];
  for (const network of Object.keys(NETWORKS) as Network[]) {
    try {
      matches.push(details(decodeAddress(encoded, network), network));
    } catch (error) {
      errors.push(error instanceof Error ? error.message : 'Invalid address');
    }
  }
  // Legacy testnet and regtest share prefixes; report both instead of guessing a unique network.
  if (matches.length > 0) return Object.freeze({ ok: true, matches: Object.freeze(matches) });
  const reason = errors.find(error => !/network/u.test(error)) ?? errors[0]!;
  const error = /checksum does not match/u.test(reason) ? '✗ checksum does not match' : reason;
  return Object.freeze({ ok: false, error });
}

export function keyAddresses(key: bigint): Readonly<{
  legacy: string; uncompressed: string; segwit: string; wif: string;
}> {
  const point = publicKeyFromPrivate(key);
  const compressed = encodePoint(point);
  return Object.freeze({
    legacy: p2pkhAddress(compressed, 'mainnet'),
    uncompressed: p2pkhAddress(encodePoint(point, false), 'mainnet'),
    segwit: p2wpkhAddress(compressed, 'mainnet'),
    wif: encodeWif(key, { compressed: true, network: 'mainnet' }),
  });
}

export function scriptAddressLabel(script: Uint8Array): string {
  const address = scriptPubKeyToAddress(script);
  if (address !== null) return encodeAddress(address, 'mainnet');
  // P2PK has no address; this separately labelled hash of the key is the explorer convention.
  if (isP2PK(script)) {
    return `P2PK (no address; key's P2PKH form: ${p2pkhAddress(script.slice(1, -1), 'mainnet')})`;
  }
  return 'No address (unrecognized script)';
}
