import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sign, verify, isLowS, N, G, INFINITY, publicKeyFromPrivate,
  bigIntToBytes, bytesToBigInt } from '../src/index.js';
import { sample } from './helpers.js';

describe('ECDSA', () => {
  it('matches the widely published private-key-1 / Satoshi Nakamoto RFC6979 vector', () => {
    // bitcoinjs/bitcoinjs-lib RFC6979 fixture: message "Satoshi Nakamoto", d = 1.
    const hash = createHash('sha256').update('Satoshi Nakamoto').digest();
    const expected = {
      r: 0x934b1ea10a4b3c1757e2b0c017d0b6143ce3c9a7e6a4a49860d7a6ab210ee3d8n,
      s: 0x2442ce9d2b916064108014783e923ec36b49743e2ffa1c4496f01a512aafd9e5n,
    };
    expect(sign(hash, 1n)).toEqual(expected);
    expect(verify(expected, hash, G)).toBe(true);
  });
  it('is deterministic, low-s, and accepts high-s separately from policy', () => {
    const hash = sample('signature');
    const sig = sign(hash, 42n);
    const high = { r: sig.r, s: N - sig.s };
    expect(sign(hash, 42n)).toEqual(sig);
    expect(isLowS(sig)).toBe(true);
    expect(isLowS(high)).toBe(false);
    expect(verify(high, hash, publicKeyFromPrivate(42n))).toBe(true);
    expect(isLowS({ r: 1n, s: N / 2n })).toBe(true);
    expect(isLowS({ r: 1n, s: 0n })).toBe(false);
    expect(isLowS({ r: 1n, s: N })).toBe(false);
    expect(Object.isFrozen(sig)).toBe(true);
  });
  it('rejects tampering and the wrong key', () => {
    const hash = sample('tamper');
    const sig = sign(hash, 17n);
    const q = publicKeyFromPrivate(17n);
    expect(verify(sig, sample('different'), q)).toBe(false);
    expect(verify({ ...sig, r: sig.r + 1n }, hash, q)).toBe(false);
    expect(verify({ ...sig, s: sig.s + 1n }, hash, q)).toBe(false);
    expect(verify(sig, hash, G)).toBe(false);
    expect(verify(sig, hash, INFINITY)).toBe(false);
    expect(verify(sig, hash, { infinity: false, x: 1n, y: 1n })).toBe(false);
  });
  it.each([-1n, 0n, N, N + 1n])('rejects invalid scalar %s', (invalid) => {
    const hash = sample('range');
    expect(verify({ r: invalid, s: 1n }, hash, G)).toBe(false);
    expect(verify({ r: 1n, s: invalid }, hash, G)).toBe(false);
    expect(() => sign(hash, invalid)).toThrow();
  });
  it.each([0, 31, 33])('requires exactly 32 hash bytes (%i)', (size) => {
    expect(() => sign(new Uint8Array(size), 1n)).toThrow();
    expect(verify({ r: 1n, s: 1n }, new Uint8Array(size), G)).toBe(false);
  });
  it('rejects when the verification sum is infinity', () => {
    const hash = bigIntToBytes(N - 1n);
    expect(bytesToBigInt(hash)).toBe(N - 1n);
    expect(verify({ r: 1n, s: 1n }, hash, G)).toBe(false);
  });
});
