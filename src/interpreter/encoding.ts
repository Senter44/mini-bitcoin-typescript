import { bytesToBigInt } from '../bytes.js';
import { decodeDER } from '../der.js';
import type { Signature } from '../ecdsa.js';
import { N } from '../field.js';
import { decodePoint } from '../keys.js';
import type { Point } from '../point.js';
import { fail } from './errors.js';
import { FLAGS } from './flags.js';

export function validSignatureEncoding(sig: Uint8Array): boolean {
  try { decodeDER(sig.slice(0, -1)); return sig.length >= 9 && sig.length <= 73; }
  catch { return false; }
}
function laxInteger(bytes: Uint8Array, offset: number) {
  if (bytes[offset] !== 2 || offset + 1 >= bytes.length) return null;
  let p = offset + 2; let length = bytes[offset + 1]!;
  if (length & 128) {
    let width = length - 128;
    if (width > bytes.length - p) return null;
    while (width && bytes[p] === 0) { p++; width--; }
    if (width >= 4) return null;
    length = 0;
    while (width--) length = length * 256 + bytes[p++]!;
  }
  if (length > bytes.length - p) return null;
  const next = p + length;
  while (p < next && bytes[p] === 0) p++;
  const value = next - p > 32 ? N : bytesToBigInt(bytes.slice(p, next));
  return { value, next };
}
/** Core pubkey.cpp: tolerate negative integers, padding, long lengths and trailing garbage. */
export function parseDerLax(bytes: Uint8Array): Signature | null {
  if (bytes.length < 2 || bytes[0] !== 48) return null;
  const start = 2 + (bytes[1]! & 128 ? bytes[1]! - 128 : 0);
  if (start > bytes.length) return null;
  const r = laxInteger(bytes, start);
  if (!r) return null;
  const s = laxInteger(bytes, r.next);
  if (!s) return null;
  // Core's compact parser replaces BOTH scalars with zero on overflow.
  return Object.freeze(r.value >= N || s.value >= N ? { r: 0n, s: 0n } : { r: r.value, s: s.value });
}
export function definedHashType(sig: Uint8Array): boolean {
  const type = (sig.at(-1) ?? 0) & ~128;
  return type >= 1 && type <= 3;
}
export function compressedKey(key: Uint8Array): boolean {
  return key.length === 33 && (key[0] === 2 || key[0] === 3);
}
export function canonicalKey(key: Uint8Array): boolean {
  return compressedKey(key) || (key.length === 65 && key[0] === 4);
}
export function checkSignatureEncoding(sig: Uint8Array, flags: number): void {
  if (!sig.length) return;
  if ((flags & (FLAGS.DERSIG | FLAGS.LOW_S | FLAGS.STRICTENC)) && !validSignatureEncoding(sig)) {
    fail('SIG_DER');
  }
  if ((flags & FLAGS.LOW_S) && parseDerLax(sig.slice(0, -1))!.s > N / 2n) fail('SIG_HIGH_S');
  if ((flags & FLAGS.STRICTENC) && !definedHashType(sig)) fail('SIG_HASHTYPE');
}
export function checkKeyEncoding(key: Uint8Array, flags: number, witness: boolean): void {
  if ((flags & FLAGS.STRICTENC) && !canonicalKey(key)) fail('PUBKEYTYPE');
  if (witness && (flags & FLAGS.WITNESS_PUBKEYTYPE) && !compressedKey(key)) fail('WITNESS_PUBKEYTYPE');
}
export function laxPoint(key: Uint8Array): Point {
  // Hybrid keys are historical consensus encodings; the public decodePoint API stays strict.
  if (key.length === 65 && (key[0] === 6 || key[0] === 7)) {
    if ((key[64]! & 1) !== (key[0]! & 1)) throw new Error('Hybrid key parity mismatch');
    return decodePoint(new Uint8Array([4, ...key.slice(1)]));
  }
  return decodePoint(key);
}
