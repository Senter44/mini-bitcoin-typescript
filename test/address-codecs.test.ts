import { expect, it } from 'vitest';
import {
  base58Encode, base58Decode, base58CheckEncode, base58CheckDecode,
  bech32Encode, bech32Decode, convertBits, hexToBytes,
} from '../src/index.js';

it('preserves all leading zeros, including empty and all-zero inputs', () => {
  for (const hex of ['', '00', '0000', '000001', 'ff', '00ff']) {
    const bytes = hexToBytes(hex);
    expect(base58Decode(base58Encode(bytes))).toEqual(bytes);
    expect(base58CheckDecode(base58CheckEncode(bytes))).toEqual(bytes);
  }
  expect(base58Encode(hexToBytes('000001'))).toBe('112');
});

it.each(['0', 'O', 'I', 'l', ' 1', '1 ', '\n1', '1\t', 'é', '😀'])(
  'rejects non-Base58 characters %j', encoded => {
    expect(() => base58Decode(encoded)).toThrow(/character/i);
  },
);

it('checks the four checksum bytes and minimum length', () => {
  for (const bytes of [new Uint8Array(), new Uint8Array(3)]) {
    expect(() => base58CheckDecode(base58Encode(bytes))).toThrow(/short/i);
  }
  const good = base58CheckEncode(hexToBytes('00010203'));
  const raw = base58Decode(good);
  for (let i = raw.length - 4; i < raw.length; i++) {
    const bad = raw.slice();
    bad[i] = bad[i]! ^ 1;
    expect(() => base58CheckDecode(base58Encode(bad))).toThrow(/checksum/i);
  }
  expect(() => base58CheckDecode(good.slice(0, -1) + (good.endsWith('1') ? '2' : '1')))
    .toThrow(/checksum/i);
});

it('encodes lowercase, accepts uppercase, rejects mixed case, and uses the last separator', () => {
  const encoded = bech32Encode('A1B', [0, 31], 'bech32m');
  expect(encoded).toBe(encoded.toLowerCase());
  expect(bech32Decode(encoded.toUpperCase())).toEqual({ hrp: 'a1b', words: [0, 31], variant: 'bech32m' });
  expect(() => bech32Decode('A' + encoded.slice(1))).toThrow(/case/i);
  expect(() => bech32Encode('aB', [], 'bech32')).toThrow(/case/i);
  const kelvin = bech32Encode('k', [], 'bech32').toUpperCase().replace('K', '\u212a');
  expect(() => bech32Decode(kelvin)).toThrow(/ASCII|HRP/i);
  const kelvinData = bech32Encode('a', [22], 'bech32').toUpperCase().replace('K', '\u212a');
  expect(() => bech32Decode(kelvinData)).toThrow(/ASCII|character/i);
});

it('validates HRP, total length and 5-bit words on encode', () => {
  for (const hrp of ['', 'a'.repeat(84), ' ', '\x7f', '\x80', 'é']) {
    expect(() => bech32Encode(hrp, [], 'bech32')).toThrow();
  }
  expect(bech32Encode('a'.repeat(83), [], 'bech32')).toHaveLength(90);
  expect(() => bech32Encode('a'.repeat(83), [1], 'bech32')).toThrow(/length/i);
  for (const word of [-1, 32, 1.5, NaN, Infinity]) {
    expect(() => bech32Encode('bc', [word], 'bech32')).toThrow();
  }
});

it('converts bits with explicit padding and strict input ranges', () => {
  expect(convertBits([255], 8, 5, true)).toEqual([31, 28]);
  expect(convertBits([31, 28], 5, 8, false)).toEqual([255]);
  expect(convertBits([], 8, 5, true)).toEqual([]);
  expect(convertBits([0], 8, 8, false)).toEqual([0]);
  expect(() => convertBits([0], 5, 8, false)).toThrow(/padding/i);
  expect(() => convertBits([31, 29], 5, 8, false)).toThrow(/padding/i);
  for (const value of [-1, 32, 0.5, NaN, Infinity]) {
    expect(() => convertBits([value], 5, 8, false)).toThrow();
  }
  for (const width of [0, -1, 9, 1.5, NaN]) {
    expect(() => convertBits([], width, 8, true)).toThrow();
    expect(() => convertBits([], 8, width, true)).toThrow();
  }
  for (let size = 0; size <= 40; size++) {
    const data = Array.from({ length: size }, (_, i) => (size * 19 + i * 37) % 256);
    expect(convertBits(convertBits(data, 8, 5, true), 5, 8, false)).toEqual(data);
  }
});

// Added by the reviewer: BIP 173's over-long vector also has an 84-character HRP, so it never reached the
// 90-character check. These two strings have valid checksums (computed independently by the reviewer).
it('rejects a 91-character string with a valid checksum and accepts 90', () => {
  const at90 = 'bc1' + 'q'.repeat(81) + '755kml';
  const at91 = 'bc1' + 'q'.repeat(82) + 'rwe2fc';
  expect(bech32Decode(at90)).toMatchObject({ hrp: 'bc', variant: 'bech32' });
  expect(() => bech32Decode(at91)).toThrow(/90/u);
});
