import { bigIntToBytes, bytesToBigInt } from './bytes.js';
import { N, P, mod, modPow } from './field.js';
import { sha256 } from './hash.js';
import { publicKeyFromPrivate } from './keys.js';
import { G, add, isOnCurve, multiply, point } from './point.js';
import type { AffinePoint, Point } from './point.js';
import { concat } from './writer.js';

export function taggedHash(tag: string, ...parts: readonly Uint8Array[]): Uint8Array {
  const prefix = sha256(new TextEncoder().encode(tag));
  return sha256(concat(prefix, prefix, ...parts));
}

/** X-only keys always lift to even y; a point and its negation have the same public key. */
export function liftX(value: bigint | Uint8Array): AffinePoint {
  if (value instanceof Uint8Array && value.length !== 32) throw new RangeError('X must be 32 bytes');
  const x = typeof value === 'bigint' ? value : bytesToBigInt(value);
  if (x < 0n || x >= P) throw new RangeError('X must be less than P');
  const c = mod(x * x * x + 7n, P);
  const y = modPow(c, (P + 1n) / 4n, P);
  if (mod(y * y, P) !== c) throw new RangeError('X is not on secp256k1');
  return point(x, y & 1n ? P - y : y);
}

export function xOnly(q: Point): Uint8Array {
  if (q.infinity || !isOnCurve(q)) throw new RangeError('Expected a finite curve point');
  return bigIntToBytes(q.x);
}

const challenge = (r: Uint8Array, key: Uint8Array, message: Uint8Array) =>
  bytesToBigInt(taggedHash('BIP0340/challenge', r, key, message)) % N;

/** Educational, variable-time signing. Real wallets use fresh random auxRand, not this toy default. */
export function schnorrSign(
  message: Uint8Array, privateKey: bigint, auxRand: Uint8Array = new Uint8Array(32),
): Uint8Array {
  const pub = publicKeyFromPrivate(privateKey);
  if (auxRand.length !== 32) throw new RangeError('Auxiliary randomness must be 32 bytes');
  // Normalize the secret to the even-y lift of its x-only key before making a nonce.
  const d = pub.y & 1n ? N - privateKey : privateKey;
  const key = xOnly(pub);
  const aux = taggedHash('BIP0340/aux', auxRand);
  const t = bigIntToBytes(d).map((b, i) => b ^ aux[i]!);
  const nonce = bytesToBigInt(taggedHash('BIP0340/nonce', t, key, message)) % N;
  if (nonce === 0n) throw new Error('Schnorr nonce is zero');
  const rPoint = publicKeyFromPrivate(nonce);
  const k = rPoint.y & 1n ? N - nonce : nonce;
  const r = xOnly(rPoint);
  const signature = concat(r, bigIntToBytes(mod(k + challenge(r, key, message) * d, N)));
  if (!schnorrVerify(signature, message, key)) throw new Error('Schnorr signing self-check failed');
  return signature;
}

export function schnorrVerify(signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array): boolean {
  try {
    if (signature.length !== 64) return false;
    const pub = liftX(publicKey);
    const r = bytesToBigInt(signature.slice(0, 32));
    const s = bytesToBigInt(signature.slice(32));
    if (r >= P || s >= N) return false;
    const e = challenge(signature.slice(0, 32), publicKey, message);
    const result = add(multiply(s, G), multiply(-e, pub));
    // Infinity is never a signature point, even when r happens to be zero.
    return !result.infinity && (result.y & 1n) === 0n && result.x === r;
  } catch { return false; } // Malformed public inputs must never escape the verifier as exceptions.
}
