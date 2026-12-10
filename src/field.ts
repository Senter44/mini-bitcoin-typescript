/** secp256k1: y² = x³ + 7 over F_p; the generator has prime order N. */
export const P = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn;
export const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;

export function mod(a: bigint, m: bigint): bigint {
  if (m <= 0n) throw new RangeError('Modulus must be positive');
  return ((a % m) + m) % m;
}

export function modInverse(a: bigint, m: bigint): bigint {
  if (m <= 1n) throw new RangeError('Inverse requires modulus > 1');
  let remainder = mod(a, m);
  let previousRemainder = m;
  let coefficient = 1n;
  let previousCoefficient = 0n;
  // Extended Euclid tracks the coefficient of a in gcd(a, m).
  while (remainder !== 0n) {
    const quotient = previousRemainder / remainder;
    [previousRemainder, remainder] = [remainder, previousRemainder - quotient * remainder];
    [previousCoefficient, coefficient] = [coefficient, previousCoefficient - quotient * coefficient];
  }
  if (previousRemainder !== 1n) throw new RangeError('Value has no modular inverse');
  return mod(previousCoefficient, m);
}

export function modPow(base: bigint, exponent: bigint, m: bigint): bigint {
  if (exponent < 0n) throw new RangeError('Exponent must be non-negative');
  let factor = mod(base, m);
  let result = mod(1n, m);
  let remaining = exponent;
  // Square-and-multiply reads one binary digit of the exponent at a time.
  while (remaining > 0n) {
    if (remaining & 1n) result = mod(result * factor, m);
    factor = mod(factor * factor, m);
    remaining >>= 1n;
  }
  return result;
}
