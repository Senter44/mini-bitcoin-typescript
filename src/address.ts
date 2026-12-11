import { base58CheckEncode, base58CheckDecode } from './base58.js';
import { bech32Encode, bech32Decode, convertBits } from './bech32.js';
import { hash160, sha256 } from './hash.js';
import { decodePoint } from './keys.js';
import { isP2PKH } from './script.js';

export const NETWORKS = Object.freeze({
  mainnet: Object.freeze({ p2pkh: 0x00, p2sh: 0x05, wif: 0x80, hrp: 'bc' }),
  testnet: Object.freeze({ p2pkh: 0x6f, p2sh: 0xc4, wif: 0xef, hrp: 'tb' }),
  regtest: Object.freeze({ p2pkh: 0x6f, p2sh: 0xc4, wif: 0xef, hrp: 'bcrt' }),
});
export type Network = keyof typeof NETWORKS;
export type Address = Readonly<{ type: 'p2pkh'; hash: Uint8Array }>
  | Readonly<{ type: 'p2sh'; hash: Uint8Array }>
  | Readonly<{ type: 'witness'; version: number; program: Uint8Array }>;

function validWitness(version: number, length: number): boolean {
  return Number.isInteger(version) && version >= 0 && version <= 16 && length >= 2 && length <= 40
    && (version !== 0 || length === 20 || length === 32);
}

function legacy(type: 'p2pkh' | 'p2sh', bytes: Uint8Array): Address {
  const owned = new Uint8Array(bytes);
  return Object.freeze({ type, get hash() { return owned.slice(); } });
}

function witness(version: number, bytes: Uint8Array): Address {
  if (!validWitness(version, bytes.length)) throw new RangeError('Invalid witness version or program length');
  const owned = new Uint8Array(bytes);
  return Object.freeze({ type: 'witness', version, get program() { return owned.slice(); } });
}

function validateAddress(address: Address): void {
  if (address.type === 'witness') {
    if (!validWitness(address.version, address.program.length)) {
      throw new RangeError('Invalid witness version or program length');
    }
  } else if (address.hash.length !== 20) throw new RangeError('Address hash must be 20 bytes');
}

export function encodeAddress(address: Address, network: Network): string {
  validateAddress(address);
  const params = NETWORKS[network];
  if (address.type !== 'witness') {
    return base58CheckEncode(new Uint8Array([params[address.type], ...address.hash]));
  }
  // The witness version selects the checksum variant; v0 and v1+ are never interchangeable.
  const variant = address.version === 0 ? 'bech32' : 'bech32m';
  return bech32Encode(params.hrp, [address.version, ...convertBits(address.program, 8, 5, true)], variant);
}

function decodeWitness(encoded: string, network: Network): Address {
  const { hrp, words, variant } = bech32Decode(encoded);
  if (hrp !== NETWORKS[network].hrp) throw new Error('Address HRP does not match network');
  const version = words[0];
  if (version === undefined) throw new Error('Missing witness version');
  if (variant !== (version === 0 ? 'bech32' : 'bech32m')) {
    throw new Error('Wrong checksum variant for witness version');
  }
  return witness(version, new Uint8Array(convertBits(words.slice(1), 5, 8, false)));
}

export function decodeAddress(encoded: string, network: Network): Address {
  if (/^(bc|tb|bcrt)1/iu.test(encoded)) return decodeWitness(encoded, network);
  const payload = base58CheckDecode(encoded);
  if (payload.length !== 21) throw new RangeError('Legacy address payload must be 21 bytes');
  const params = NETWORKS[network];
  if (payload[0] === params.p2pkh) return legacy('p2pkh', payload.slice(1));
  if (payload[0] === params.p2sh) return legacy('p2sh', payload.slice(1));
  throw new Error('Address version does not match network');
}

export function addressToScriptPubKey(address: Address): Uint8Array {
  validateAddress(address);
  if (address.type === 'p2pkh') return new Uint8Array([0x76, 0xa9, 20, ...address.hash, 0x88, 0xac]);
  if (address.type === 'p2sh') return new Uint8Array([0xa9, 20, ...address.hash, 0x87]);
  const opcode = address.version === 0 ? 0 : 0x50 + address.version;
  const program = address.program;
  return new Uint8Array([opcode, program.length, ...program]);
}

export function scriptPubKeyToAddress(script: Uint8Array): Address | null {
  if (isP2PKH(script)) return legacy('p2pkh', script.subarray(3, 23));
  if (script.length === 23 && script[0] === 0xa9 && script[1] === 20 && script[22] === 0x87) {
    return legacy('p2sh', script.subarray(2, 22));
  }
  const opcode = script[0];
  const version = opcode === 0 ? 0 : opcode !== undefined && opcode >= 0x51 && opcode <= 0x60
    ? opcode - 0x50 : -1;
  const length = script.length - 2;
  if (script[1] === length && validWitness(version, length)) return witness(version, script.subarray(2));
  // P2PK has no address. An explorer's P2PKH label is a convention, not this script's address.
  return null;
}

export function p2pkhAddress(publicKeyBytes: Uint8Array, network: Network): string {
  decodePoint(publicKeyBytes);
  // Hash the exact encoding: compressed and uncompressed forms of one key have different addresses.
  // Historic 2009-2010 P2PK keys use the uncompressed form.
  return encodeAddress({ type: 'p2pkh', hash: hash160(publicKeyBytes) }, network);
}

export function p2shAddress(redeemScript: Uint8Array, network: Network): string {
  return encodeAddress({ type: 'p2sh', hash: hash160(redeemScript) }, network);
}

export function p2wpkhAddress(compressedKey: Uint8Array, network: Network): string {
  if (compressedKey.length !== 33 || (compressedKey[0] !== 2 && compressedKey[0] !== 3)) {
    throw new TypeError('P2WPKH requires a compressed public key');
  }
  decodePoint(compressedKey);
  return encodeAddress({ type: 'witness', version: 0, program: hash160(compressedKey) }, network);
}

export function p2wshAddress(witnessScript: Uint8Array, network: Network): string {
  return encodeAddress({ type: 'witness', version: 0, program: sha256(witnessScript) }, network);
}

export function p2trAddress(outputKey: Uint8Array, network: Network): string {
  if (outputKey.length !== 32) throw new RangeError('Taproot output key must be 32 bytes');
  return encodeAddress({ type: 'witness', version: 1, program: outputKey }, network);
}
