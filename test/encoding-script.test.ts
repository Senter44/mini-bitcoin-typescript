import { expect, it } from 'vitest';
import { sha256, hash256, hash160, bytesToHex, hexToBytes, readBytes, readU8,
  readU32LE, readU64LE, readCompactSize, writeU32LE, writeU64LE,
  writeCompactSize, concat, parseScript, isP2PK, isP2PKH } from '../src/index.js';

it('matches fixed empty-message hash vectors', () => {
  const empty = new Uint8Array();
  expect(bytesToHex(sha256(empty))).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  expect(bytesToHex(hash256(empty))).toBe('5df6e0e2761359d30a8275058e299fcc0381534545f55cf43e41983f5d4c9456');
  expect(bytesToHex(hash160(empty))).toBe('b472a266d0bd89c13706a4132ccfb16f7c3b9fcb');
});

it('reads integers with offsets and copies byte slices', () => {
  const raw = hexToBytes('ff78563412ffffffffffffffff');
  expect(readU8(raw)).toEqual({ value: 255, next: 1 });
  expect(readU32LE(raw, 1)).toEqual({ value: 0x12345678, next: 5 });
  expect(readU64LE(raw, 5)).toEqual({ value: 0xffffffffffffffffn, next: 13 });
  expect(writeU32LE(0x12345678)).toEqual(raw.slice(1, 5));
  expect(writeU64LE(0xffffffffffffffffn)).toEqual(raw.slice(5));
  readBytes(raw, 1).value.fill(0);
  expect(raw[0]).toBe(255);
  expect(concat()).toEqual(new Uint8Array());
});

it.each([
  [0n, '00'], [252n, 'fc'], [253n, 'fdfd00'], [65535n, 'fdffff'],
  [65536n, 'fe00000100'], [0xffffffffn, 'feffffffff'],
  [0x100000000n, 'ff0000000001000000'], [0xffffffffffffffffn, 'ffffffffffffffffff'],
] as const)('round-trips CompactSize %s with canonical bytes', (value, hex) => {
  expect(bytesToHex(writeCompactSize(value))).toBe(hex);
  expect(readCompactSize(hexToBytes(hex))).toEqual({ value, next: hex.length / 2 });
});

it.each(['fdfc00', 'feffff0000', 'ffffffffff00000000'])('rejects noncanonical %s', (hex) => {
  expect(() => readCompactSize(hexToBytes(hex))).toThrow(/non.canonical/i);
});
it.each(['', 'fd', 'fd01', 'fe010203', 'ff01020304050607'])('rejects truncated %s', (hex) => {
  expect(() => readCompactSize(hexToBytes(hex))).toThrow(/truncat/i);
});

it('rejects invalid reader offsets and unsigned writer ranges', () => {
  for (const offset of [-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    expect(() => readU8(new Uint8Array(8), offset)).toThrow();
  }
  expect(() => readBytes(new Uint8Array(1), -1)).toThrow();
  expect(() => readU32LE(new Uint8Array(3))).toThrow(/truncat/i);
  expect(() => readU64LE(new Uint8Array(7))).toThrow(/truncat/i);
  for (const n of [-1, 2 ** 32, 0.5, NaN]) expect(() => writeU32LE(n)).toThrow();
  for (const n of [-1n, 1n << 64n]) {
    expect(() => writeU64LE(n)).toThrow();
    expect(() => writeCompactSize(n)).toThrow();
  }
});

it.each(['01ab', '4c01ab', '4d0100ab', '4e01000000ab'])('parses push %s', (hex) => {
  const ops = parseScript(hexToBytes(hex));
  expect(ops).toHaveLength(1);
  expect(ops[0]).toMatchObject({ kind: 'push', data: hexToBytes('ab') });
});
it('parses opcodes, empty pushes and maximum direct push', () => {
  expect(parseScript(hexToBytes('0076abac'))).toEqual([0, 0x76, 0xab, 0xac].map((opcode) => ({ kind: 'opcode', opcode })));
  expect(parseScript(hexToBytes('4c00'))[0]).toMatchObject({ kind: 'push', data: new Uint8Array() });
  expect(parseScript(concat(new Uint8Array([75]), new Uint8Array(75)))).toHaveLength(1);
});
it.each(['01', '02ff', '4c', '4c02ff', '4d01', '4d0200ff', '4e010203', '4effffffff'])('rejects truncated push %s', (hex) => {
  expect(() => parseScript(hexToBytes(hex))).toThrow(/truncat/i);
});
it('recognizes exact P2PKH and P2PK templates only', () => {
  const pkh = hexToBytes('76a914' + '00'.repeat(20) + '88ac');
  expect(isP2PKH(pkh)).toBe(true);
  for (const index of [0, 1, 2, 23, 24]) {
    const bad = pkh.slice(); bad[index] = 0;
    expect(isP2PKH(bad)).toBe(false);
  }
  expect(isP2PKH(pkh.slice(1))).toBe(false);
  for (const size of [33, 65]) {
    const pk = concat(new Uint8Array([size]), new Uint8Array(size), new Uint8Array([0xac]));
    expect(isP2PK(pk)).toBe(true);
    expect(isP2PK(pk.slice(0, -1))).toBe(false);
    pk[pk.length - 1] = 0;
    expect(isP2PK(pk)).toBe(false);
  }
  expect(isP2PK(new Uint8Array())).toBe(false);
});

it('reads PUSHDATA2/4 lengths in little-endian order beyond one byte', () => {
  for (const [prefix, size] of [['4d0001', 256], ['4e00000100', 65536]] as const) {
    const data = new Uint8Array(size).fill(0xab);
    expect(parseScript(concat(hexToBytes(prefix), data))[0]).toMatchObject({ kind: 'push', data });
  }
});
