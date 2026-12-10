import { P, N, mod, modPow } from './field.js';
import { G, isOnCurve, multiply, point } from './point.js';
import type { AffinePoint, Point } from './point.js';
import { bytesToBigInt, bigIntToBytes } from './bytes.js';
import { sha256 } from './hash.js';

/** Toy brain wallet: hashing words into a key is UNSAFE for real money. */
export function keyFromWords(words: string): bigint {
  return bytesToBigInt(sha256(new TextEncoder().encode(words))) % (N - 1n) + 1n;
}

export function publicKeyFromPrivate(d: bigint): AffinePoint {
  if (d < 1n || d >= N) throw new RangeError('Private key must satisfy 1 <= d < N');
  const result = multiply(d, G);
  if (result.infinity) throw new Error('Valid private key unexpectedly produced infinity');
  return result;
}

export function encodePoint(q: Point, compressed = true): Uint8Array {
  if (q.infinity || !isOnCurve(q)) throw new RangeError('Expected a finite curve point');
  const x = bigIntToBytes(q.x);
  if (compressed) return new Uint8Array([2 + Number(q.y & 1n), ...x]);
  return new Uint8Array([4, ...x, ...bigIntToBytes(q.y)]);
}

export function decodePoint(bytes: Uint8Array): Point {
  const prefix = bytes[0];
  if (prefix === 4 && bytes.length === 65) {
    return point(bytesToBigInt(bytes.slice(1, 33)), bytesToBigInt(bytes.slice(33)));
  }
  if ((prefix !== 2 && prefix !== 3) || bytes.length !== 33) {
    throw new TypeError('Invalid SEC1 prefix or length');
  }
  const x = bytesToBigInt(bytes.slice(1));
  if (x >= P) throw new RangeError('SEC1 x coordinate must be less than P');
  const squaredY = mod(x * x * x + 7n, P);
  // Since P ≡ 3 (mod 4), a square root candidate is a^((P+1)/4).
  const root = modPow(squaredY, (P + 1n) / 4n, P);
  const y = Number(root & 1n) === prefix - 2 ? root : mod(-root, P);
  // A nonresidue also produces a candidate, so validate the curve equation.
  return point(x, y);
}
