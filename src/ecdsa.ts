/** Educational, variable-time code: NOT constant-time and NOT for real keys. */
import { createHmac } from 'node:crypto';
import { N, mod, modInverse } from './field.js';
import { G, add, isOnCurve, multiply } from './point.js';
import type { Point } from './point.js';
import { bytesToBigInt, bigIntToBytes } from './bytes.js';

export type Signature = Readonly<{ r: bigint; s: bigint }>;

function hmac(key: Uint8Array, ...parts: Uint8Array[]): Uint8Array {
  const hash = createHmac('sha256', key);
  for (const part of parts) hash.update(part);
  return hash.digest();
}

/** RFC 6979 §3.2: HMAC-DRBG with int2octets(d) and bits2octets(hash). */
function* deterministicNonces(hash: Uint8Array, d: bigint): Generator<bigint> {
  let key: Uint8Array = new Uint8Array(32);
  let value: Uint8Array = new Uint8Array(32).fill(1);
  const secret = bigIntToBytes(d);
  const reducedHash = bigIntToBytes(mod(bytesToBigInt(hash), N));
  key = hmac(key, value, new Uint8Array([0]), secret, reducedHash);
  value = hmac(key, value);
  key = hmac(key, value, new Uint8Array([1]), secret, reducedHash);
  value = hmac(key, value);
  for (;;) {
    value = hmac(key, value);
    const candidate = bytesToBigInt(value);
    if (candidate > 0n && candidate < N) yield candidate;
    // Step h: also run this after a valid nonce produced r = 0 or s = 0.
    key = hmac(key, value, new Uint8Array([0]));
    value = hmac(key, value);
  }
}

export function sign(msgHash32: Uint8Array, d: bigint): Signature {
  if (msgHash32.length !== 32) throw new RangeError('Expected a 32-byte message hash');
  if (d < 1n || d >= N) throw new RangeError('Private key must satisfy 1 <= d < N');
  const z = bytesToBigInt(msgHash32);
  for (const k of deterministicNonces(msgHash32, d)) {
    const noncePoint = multiply(k, G);
    if (noncePoint.infinity) throw new Error('Nonzero nonce unexpectedly produced infinity');
    const r = mod(noncePoint.x, N);
    if (r === 0n) continue;
    // ECDSA: s = k⁻¹(z + r*d) mod N. Retry zero components per RFC 6979.
    const s = mod(modInverse(k, N) * (z + r * d), N);
    if (s === 0n) continue;
    return Object.freeze({ r, s: s > N / 2n ? N - s : s });
  }
  throw new Error('Nonce generator unexpectedly terminated');
}

/** Checks s only; verify() separately enforces signature validity. */
export function isLowS(sig: Signature): boolean {
  return sig.s >= 1n && sig.s <= N / 2n;
}

/** Accepts high-s signatures. Use isLowS separately to enforce low-s policy. */
export function verify(sig: Signature, msgHash32: Uint8Array, q: Point): boolean {
  if (msgHash32.length !== 32 || q.infinity || !isOnCurve(q)) return false;
  if (sig.r < 1n || sig.r >= N || sig.s < 1n || sig.s >= N) return false;
  const inverseS = modInverse(sig.s, N);
  const z = bytesToBigInt(msgHash32);
  // R = (z/s)G + (r/s)Q; valid iff R is finite and R.x mod N equals r.
  const result = add(multiply(mod(z * inverseS, N), G), multiply(mod(sig.r * inverseS, N), q));
  return !result.infinity && mod(result.x, N) === sig.r;
}
