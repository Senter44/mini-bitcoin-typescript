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

// Speed: multiply works in Jacobian coordinates. (X, Y, Z) stands for the affine point (X/Z², Y/Z³),
// so adding and doubling need no division. One modular inverse at the end replaces one per step,
// which makes multiply about 10 times faster. add() and double() above show the same group law.
type Jacobian = readonly [x: bigint, y: bigint, z: bigint];
const JACOBIAN_INFINITY: Jacobian = [0n, 1n, 0n];
const fp = (a: bigint): bigint => {
  const r = a % P;
  return r < 0n ? r + P : r;
};

function jacobianDouble([x, y, z]: Jacobian): Jacobian {
  // Infinity (Z = 0) needs no special case: the new Z = 2·Y·Z is 0 again.
  const xx = fp(x * x), yy = fp(y * y), yyyy = fp(yy * yy);
  const d = fp(2n * (fp((x + yy) * (x + yy)) - xx - yyyy));
  const e = fp(3n * xx);
  const x3 = fp(e * e - 2n * d);
  return [x3, fp(e * (d - x3) - 8n * yyyy), fp(2n * y * z)];
}

function jacobianAdd(p: Jacobian, q: Jacobian): Jacobian {
  if (p[2] === 0n) return q;
  if (q[2] === 0n) return p;
  const [x1, y1, z1] = p;
  const [x2, y2, z2] = q;
  const z1z1 = fp(z1 * z1), z2z2 = fp(z2 * z2);
  const u1 = fp(x1 * z2z2), s1 = fp(y1 * z2 * z2z2);
  const h = fp(x2 * z1z1 - u1), r = fp(y2 * z1 * z1z1 - s1);
  // Same x: equal points double, opposite points cancel. (multiply never meets this while scalar < N.)
  if (h === 0n) return r === 0n ? jacobianDouble(p) : JACOBIAN_INFINITY;
  const hh = fp(h * h), hhh = fp(h * hh), v = fp(u1 * hh);
  const x3 = fp(r * r - hhh - 2n * v);
  return [x3, fp(r * (v - x3) - s1 * hhh), fp(z1 * z2 * h)];
}

export function multiply(k: bigint, q: Point): Point {
  if (q.infinity) return INFINITY;
  let scalar = mod(k, N);
  let result = JACOBIAN_INFINITY;
  let addend: Jacobian = [q.x, q.y, 1n];
  // Binary double-and-add. Reducing modulo N also handles negative scalars.
  while (scalar > 0n) {
    if (scalar & 1n) result = jacobianAdd(result, addend);
    addend = jacobianDouble(addend);
    scalar >>= 1n;
  }
  const [x, y, z] = result;
  if (z === 0n) return INFINITY;
  const zInverse = modInverse(z, P);
  const zInverse2 = fp(zInverse * zInverse);
  // point() re-checks the curve equation, so an arithmetic slip still fails loudly.
  return point(fp(x * zInverse2), fp(y * zInverse2 * zInverse));
}
