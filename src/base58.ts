import { bytesToBigInt } from './bytes.js';
import { hash256 } from './hash.js';
import { concat } from './writer.js';

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export function base58Encode(bytes: Uint8Array): string {
  let value = bytesToBigInt(bytes);
  let encoded = '';
  while (value > 0n) {
    encoded = ALPHABET[Number(value % 58n)]! + encoded;
    value /= 58n;
  }
  // Integer conversion loses leading zero bytes; each must survive as a leading '1'.
  for (const byte of bytes) {
    if (byte !== 0) break;
    encoded = '1' + encoded;
  }
  return encoded;
}

export function base58Decode(encoded: string): Uint8Array {
  let value = 0n;
  for (const character of encoded) {
    const digit = ALPHABET.indexOf(character);
    if (digit < 0) throw new TypeError('Invalid Base58 character');
    value = value * 58n + BigInt(digit);
  }
  const bytes: number[] = [];
  while (value > 0n) {
    bytes.push(Number(value & 255n));
    value >>= 8n;
  }
  for (const character of encoded) {
    if (character !== '1') break;
    bytes.push(0);
  }
  return new Uint8Array(bytes.reverse());
}

export function base58CheckEncode(payload: Uint8Array): string {
  return base58Encode(concat(payload, hash256(payload).slice(0, 4)));
}

export function base58CheckDecode(encoded: string): Uint8Array {
  const bytes = base58Decode(encoded);
  if (bytes.length < 4) throw new RangeError('Base58Check input too short');
  const payload = bytes.slice(0, -4);
  const expected = hash256(payload);
  if (bytes.slice(-4).some((byte, index) => byte !== expected[index])) {
    throw new Error('Base58Check checksum does not match');
  }
  return payload;
}
