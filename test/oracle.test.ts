import { describe, expect, it } from 'vitest';
import { N, sign, verify, publicKeyFromPrivate, encodePoint, decodePoint,
  bytesToBigInt, bigIntToBytes } from '../src/index.js';
import { SEED, sample, secp } from './helpers.js';

describe(`noble differential oracle (seed=${SEED})`, () => {
  it.each(Array.from({ length: 200 }, (_, i) => i))('private key/hash sample %i', (i) => {
    const d = bytesToBigInt(sample(`key:${i}`)) % (N - 1n) + 1n;
    const hash = sample(`hash:${i}`);
    const privateBytes = bigIntToBytes(d);
    const q = publicKeyFromPrivate(d);
    for (const compressed of [true, false]) {
      const expected = secp.getPublicKey(privateBytes, compressed);
      expect(encodePoint(q, compressed)).toEqual(expected);
      expect(decodePoint(expected)).toEqual(q);
    }
    const ours = sign(hash, d);
    const compact = new Uint8Array([...bigIntToBytes(ours.r), ...bigIntToBytes(ours.s)]);
    const theirs = secp.sign(hash, privateBytes, { prehash: false, extraEntropy: false });
    expect(compact).toEqual(theirs);
    expect(secp.verify(compact, hash, encodePoint(q, true), { prehash: false })).toBe(true);
    expect(verify({ r: bytesToBigInt(theirs.slice(0, 32)),
      s: bytesToBigInt(theirs.slice(32)) }, hash, q)).toBe(true);
  });

  it.each([0n, N - 1n, N, N + 1n, 2n ** 256n - 1n])('RFC6979 bits2octets boundary %s', (z) => {
    const hash = bigIntToBytes(z);
    const ours = sign(hash, N - 1n);
    const theirs = secp.sign(hash, bigIntToBytes(N - 1n), { prehash: false });
    expect(new Uint8Array([...bigIntToBytes(ours.r), ...bigIntToBytes(ours.s)])).toEqual(theirs);
    expect(verify(ours, hash, publicKeyFromPrivate(N - 1n))).toBe(true);
  });
});
