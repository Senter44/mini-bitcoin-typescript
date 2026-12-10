import { bigIntToBytes, bytesToBigInt } from './bytes.js';
import type { Signature } from './ecdsa.js';

function encodeInteger(value: bigint): Uint8Array {
  if (value < 0n) throw new RangeError('DER integer must be non-negative');
  const width = Math.max(1, Math.ceil(value.toString(16).length / 2));
  // With a one-byte second INTEGER, at most 65 payload bytes fit the 72-byte limit.
  if (width > 65) throw new RangeError('Integer exceeds Bitcoin DER size limit');
  const bytes = bigIntToBytes(value, width);
  const padded = (bytes[0]! & 0x80) !== 0 ? new Uint8Array([0, ...bytes]) : bytes;
  return new Uint8Array([2, padded.length, ...padded]);
}

/** BIP66 structure, without the transaction's trailing sighash byte (8..72 bytes). */
export function encodeDER(sig: Signature): Uint8Array {
  const r = encodeInteger(sig.r);
  const s = encodeInteger(sig.s);
  const length = r.length + s.length;
  if (length > 70) throw new RangeError('Signature exceeds Bitcoin DER size limit');
  return new Uint8Array([0x30, length, ...r, ...s]);
}

function decodeInteger(bytes: Uint8Array, offset: number): Readonly<{ value: bigint; end: number }> {
  if (bytes[offset] !== 2) throw new TypeError('Expected DER INTEGER');
  const length = bytes[offset + 1];
  if (length === undefined || length === 0 || length >= 128) {
    throw new TypeError('Invalid DER integer length');
  }
  const start = offset + 2;
  const end = start + length;
  if (end > bytes.length) throw new TypeError('Truncated DER integer');
  const first = bytes[start]!;
  if ((first & 0x80) !== 0) throw new TypeError('Negative DER integer');
  if (length > 1 && first === 0 && (bytes[start + 1]! & 0x80) === 0) {
    throw new TypeError('Unnecessary DER sign padding');
  }
  return { value: bytesToBigInt(bytes.slice(start, end)), end };
}

/** Strict encoding validation; zero / out-of-range scalars are rejected by verify(). */
export function decodeDER(bytes: Uint8Array): Signature {
  if (bytes.length < 8 || bytes.length > 72 || bytes[0] !== 0x30 || bytes[1] !== bytes.length - 2) {
    throw new TypeError('Invalid DER sequence or length');
  }
  const r = decodeInteger(bytes, 2);
  const s = decodeInteger(bytes, r.end);
  if (s.end !== bytes.length) throw new TypeError('Trailing DER bytes');
  return Object.freeze({ r: r.value, s: s.value });
}
