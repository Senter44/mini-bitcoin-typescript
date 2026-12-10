import { describe, expect, it } from 'vitest';
import { P, N, mod, modInverse, modPow, hexToBytes, bytesToHex,
  bytesToBigInt, bigIntToBytes } from '../src/index.js';

describe('field arithmetic', () => {
  it('has the secp256k1 constants', () => {
    expect(P).toBe(2n ** 256n - 2n ** 32n - 977n);
    expect(N.toString(16)).toBe('fffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141');
  });
  it('normalizes residues and validates the modulus', () => {
    expect(mod(-8n, 7n)).toBe(6n);
    expect(mod(8n, 7n)).toBe(1n);
    expect(mod(0n, 1n)).toBe(0n);
    expect(() => mod(1n, 0n)).toThrow();
    expect(() => mod(1n, -1n)).toThrow();
  });
  it('inverts using Euclid, including negative and oversized inputs', () => {
    expect(modInverse(3n, 11n)).toBe(4n);
    expect(modInverse(-3n, 11n)).toBe(7n);
    expect(modInverse(14n, 11n)).toBe(4n);
    expect(mod(123456789n * modInverse(123456789n, P), P)).toBe(1n);
    for (const [a, m] of [[0n, P], [P, P], [6n, 9n], [1n, 1n], [1n, 0n]]) {
      expect(() => modInverse(a!, m!)).toThrow();
    }
  });
  it('uses modular exponentiation with defined zero-exponent behavior', () => {
    expect(modPow(4n, 13n, 497n)).toBe(445n);
    expect(modPow(-2n, 3n, 7n)).toBe(6n);
    expect(modPow(5n, 0n, 7n)).toBe(1n);
    expect(modPow(5n, 0n, 1n)).toBe(0n);
    expect(() => modPow(2n, -1n, P)).toThrow();
    expect(() => modPow(2n, 1n, 0n)).toThrow();
  });
});

describe('byte helpers', () => {
  it('round-trips hex and preserves leading zero bytes', () => {
    expect(bytesToHex(hexToBytes('00aBFF'))).toBe('00abff');
    expect(hexToBytes('')).toEqual(new Uint8Array());
    for (const bad of ['0', 'xyz0', '0x01', ' 01', '01\n', 'gg']) {
      expect(() => hexToBytes(bad)).toThrow();
    }
  });
  it('converts big-endian integers with fixed widths', () => {
    expect(bytesToBigInt(hexToBytes('0100'))).toBe(256n);
    expect(bytesToBigInt(new Uint8Array())).toBe(0n);
    expect(bigIntToBytes(1n)).toHaveLength(32);
    expect(bytesToHex(bigIntToBytes(256n, 3))).toBe('000100');
    expect(bytesToBigInt(bigIntToBytes(P))).toBe(P);
    expect(bytesToHex(bigIntToBytes(0n, 1))).toBe('00');
    for (const [value, size] of [[-1n, 32], [256n, 1], [1n, 0], [1n, -1], [1n, 1.5]] as const) {
      expect(() => bigIntToBytes(value, size)).toThrow();
    }
  });
});
