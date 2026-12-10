import { describe, expect, it } from 'vitest';
import { encodeDER, decodeDER, hexToBytes, bytesToHex, N, verify, G } from '../src/index.js';

describe('strict DER (signature bytes only; no sighash byte)', () => {
  it('encodes minimal positive integers and necessary sign padding', () => {
    expect(bytesToHex(encodeDER({ r: 1n, s: 128n }))).toBe('300702010102020080');
    expect(bytesToHex(encodeDER({ r: 128n, s: 1n }))).toBe('300702020080020101');
    for (const sig of [{ r: 1n, s: 1n }, { r: N - 1n, s: N - 1n },
      { r: 0n, s: 0n }, { r: N, s: 256n }]) {
      expect(decodeDER(encodeDER(sig))).toEqual(sig);
    }
  });
  it('separates strict encoding from ECDSA scalar validity', () => {
    const zero = decodeDER(hexToBytes('3006020100020100'));
    expect(zero).toEqual({ r: 0n, s: 0n });
    expect(verify(zero, new Uint8Array(32), G)).toBe(false);
    expect(() => encodeDER({ r: -1n, s: 1n })).toThrow();
    expect(() => encodeDER({ r: 1n, s: -1n })).toThrow();
    const oversizedScalar = { r: 2n ** 256n, s: 1n };
    expect(decodeDER(encodeDER(oversizedScalar))).toEqual(oversizedScalar);
    expect(verify(oversizedScalar, new Uint8Array(32), G)).toBe(false);
    const largestEncoding = { r: 2n ** 519n - 1n, s: 1n };
    expect(encodeDER(largestEncoding)).toHaveLength(72);
    expect(decodeDER(encodeDER(largestEncoding))).toEqual(largestEncoding);
    expect(() => encodeDER({ r: 2n ** 520n, s: 1n })).toThrow();
    expect(() => encodeDER({ r: 2n ** 263n, s: 2n ** 263n })).toThrow();
  });
  it.each([
    '', '3000', '3106020101020101', '3005020101020101', '3007020101020101',
    '308106020101020101', '3006030101020101', '3006020101030101',
    '3006020080020201', '3006020101020001',
    '3006020180020101', '3006020101020180',
    '300702020001020101', '300702010102020001',
    '3006020501020101', '3006020101020501',
    '300602010102010100', '300602010102010101',
    '300702010102010100', '3006028001020101', '3006020101028001',
  ])('rejects malformed DER %s', (hex) => {
    expect(() => decodeDER(hexToBytes(hex))).toThrow();
  });
  it('rejects oversized encodings', () => {
    expect(() => decodeDER(new Uint8Array(73))).toThrow();
  });
});
