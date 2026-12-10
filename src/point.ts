import { P, N, mod, modInverse } from './field.js';

export type AffinePoint = Readonly<{ infinity: false; x: bigint; y: bigint }>;
export type Point = AffinePoint | Readonly<{ infinity: true }>;
export const INFINITY: Point = Object.freeze({ infinity: true });
export const G: AffinePoint = point(
  0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n,
  0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n,
);

/** Construct a finite point; canonical coordinates are required, never silently reduced. */
export function point(x: bigint, y: bigint): AffinePoint {
  const result: AffinePoint = Object.freeze({ infinity: false, x, y });
  if (!isOnCurve(result)) throw new RangeError('Point is not on secp256k1');
  return result;
}

/** Infinity is the group identity and counts as on-curve, but is not a public key. */
export function isOnCurve(q: Point): boolean {
  if (q.infinity) return true;
  return q.x >= 0n && q.x < P && q.y >= 0n && q.y < P
    && mod(q.y * q.y - q.x * q.x * q.x - 7n, P) === 0n;
}

export function equals(q: Point, r: Point): boolean {
  if (q.infinity || r.infinity) return q.infinity === r.infinity;
  return q.x === r.x && q.y === r.y;
}

// Arithmetic takes valid curve points, as returned by point() / decodePoint().
export function negate(q: Point): Point {
  return q.infinity ? INFINITY : point(q.x, mod(-q.y, P));
}

export function double(q: Point): Point {
  if (q.infinity) return INFINITY;
  // Slope λ = (3x² + a) / (2y), with a = 0 for secp256k1.
  // No finite secp256k1 point has y = 0: its group has odd prime order.
  const slope = mod(3n * q.x * q.x * modInverse(2n * q.y, P), P);
  const x = mod(slope * slope - 2n * q.x, P);
  return point(x, mod(slope * (q.x - x) - q.y, P));
}

export function add(q: Point, r: Point): Point {
  if (q.infinity) return r;
  if (r.infinity) return q;
  if (q.x === r.x) return q.y === r.y ? double(q) : INFINITY;
  // Secant slope λ = (y₂ - y₁) / (x₂ - x₁); reflect the third intersection.
  const slope = mod((r.y - q.y) * modInverse(r.x - q.x, P), P);
  const x = mod(slope * slope - q.x - r.x, P);
  return point(x, mod(slope * (q.x - x) - q.y, P));
}

export function multiply(k: bigint, q: Point): Point {
  let scalar = mod(k, N);
  let result = INFINITY;
  let addend = q;
  // Binary double-and-add. Reducing modulo N also handles negative scalars.
  while (scalar > 0n) {
    if (scalar & 1n) result = add(result, addend);
    addend = double(addend);
    scalar >>= 1n;
  }
  return result;
}
