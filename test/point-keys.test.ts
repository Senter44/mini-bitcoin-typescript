import { describe, expect, it } from 'vitest';
import { G, INFINITY, P, N, point, isOnCurve, add, double, negate,
  multiply, equals, publicKeyFromPrivate, encodePoint, decodePoint,
  bytesToHex, hexToBytes, bigIntToBytes, bytesToBigInt } from '../src/index.js';
import { SEED, sample } from './helpers.js';

describe('curve points and keys', () => {
  it('matches the SEC2 generator and known coordinates for 2G and 3G', () => {
    expect(isOnCurve(G)).toBe(true);
    expect(isOnCurve(INFINITY)).toBe(true);
    expect(multiply(1n, G)).toEqual(G);
    expect(multiply(N, G)).toEqual(INFINITY);
    expect(multiply(N - 1n, G)).toEqual(negate(G));
    expect(bytesToHex(encodePoint(publicKeyFromPrivate(1n), true)))
      .toBe('0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798');
    const two = point(
      0xc6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5n,
      0x1ae168fea63dc339a3c58419466ceaeef7f632653266d0e1236431a950cfe52an);
    const three = point(
      0xf9308a019258c31049344f85f89d5229b531c845836f99b08601f113bce036f9n,
      0x388f7b0f632de8140fe337e62a37f3566500a99934c2231b6cb9fd7584b8e672n);
    expect(double(G)).toEqual(two);
    expect(multiply(2n, G)).toEqual(add(G, G));
    expect(multiply(3n, G)).toEqual(three);
    expect(add(add(G, G), G)).toEqual(three);
  });
  it('handles infinity, inverse points and scalar reduction', () => {
    expect(add(G, INFINITY)).toEqual(G);
    expect(add(INFINITY, G)).toEqual(G);
    expect(add(INFINITY, INFINITY)).toEqual(INFINITY);
    expect(add(G, negate(G))).toEqual(INFINITY);
    expect(double(INFINITY)).toEqual(INFINITY);
    expect(negate(INFINITY)).toEqual(INFINITY);
    expect(multiply(0n, G)).toEqual(INFINITY);
    expect(multiply(23n, INFINITY)).toEqual(INFINITY);
    expect(multiply(N + 1n, G)).toEqual(G);
    expect(multiply(-1n, G)).toEqual(negate(G));
    expect(equals(G, G)).toBe(true);
    expect(equals(G, negate(G))).toBe(false);
    expect(equals(G, INFINITY)).toBe(false);
    expect(equals(INFINITY, G)).toBe(false);
    expect(equals(INFINITY, INFINITY)).toBe(true);
    expect(equals(G, double(G))).toBe(false);
    expect(Object.isFrozen(G)).toBe(true);
    expect(Object.isFrozen(double(G))).toBe(true);
  });
  it('rejects off-curve and noncanonical coordinates', () => {
    for (const [x, y] of [[0n, 0n], [-1n, 2n], [P, 2n], [G.x, -1n], [G.x, P]] as const) {
      expect(() => point(x, y)).toThrow();
      expect(isOnCurve({ infinity: false, x, y })).toBe(false);
    }
  });
  it.each([-1n, 0n, N, N + 1n])('rejects invalid private key %s', (d) => {
    expect(() => publicKeyFromPrivate(d)).toThrow();
  });
  it('round-trips both SEC1 forms and both y parities', () => {
    for (const q of [G, negate(G), publicKeyFromPrivate(N - 1n)]) {
      for (const compressed of [true, false]) {
        const encoded = encodePoint(q, compressed);
        expect(encoded.length).toBe(compressed ? 33 : 65);
        expect(decodePoint(encoded)).toEqual(q);
      }
    }
    expect(() => encodePoint(INFINITY, true)).toThrow();
    expect(() => encodePoint({ infinity: false, x: 0n, y: 0n }, false)).toThrow();
  });
  it('rejects SEC1 invalid lengths, prefixes, nonresidues and coordinates', () => {
    const invalid = [new Uint8Array(), new Uint8Array([0]),
      new Uint8Array([5, ...bigIntToBytes(G.x)]),
      new Uint8Array([2, ...bigIntToBytes(P)]),
      new Uint8Array([2, ...bigIntToBytes(0n)]),
      new Uint8Array([4, ...bigIntToBytes(G.x), ...bigIntToBytes(P)]),
      new Uint8Array([4, ...bigIntToBytes(1n), ...bigIntToBytes(1n)]),
      new Uint8Array([4, ...bigIntToBytes(G.x)]),
      new Uint8Array([2, ...bigIntToBytes(G.x), ...bigIntToBytes(G.y)]),
      hexToBytes('0201')];
    for (const bytes of invalid) expect(() => decodePoint(bytes)).toThrow();
  });
});

describe(`algebra (seed=${SEED})`, () => {
  it.each(Array.from({ length: 20 }, (_, i) => i))('laws for sample %i', (i) => {
    const a = bytesToBigInt(sample(`a:${i}`)) % (N - 1n) + 1n;
    const b = bytesToBigInt(sample(`b:${i}`)) % (N - 1n) + 1n;
    const c = bytesToBigInt(sample(`c:${i}`)) % (N - 1n) + 1n;
    const [q, r, s] = [multiply(a, G), multiply(b, G), multiply(c, G)];
    expect(add(q, r)).toEqual(add(r, q));
    expect(add(add(q, r), s)).toEqual(add(q, add(r, s)));
    expect(multiply(a + b, G)).toEqual(add(q, r));
    expect(add(q, negate(q))).toEqual(INFINITY);
  });
});
