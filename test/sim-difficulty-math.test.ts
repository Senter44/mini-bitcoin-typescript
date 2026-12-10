import { expect, it } from 'vitest';
import { bitsToTarget, targetToBits } from '../src/block.js';
import { nextTarget, difficultyRatio } from '../src/sim/difficulty.js';
import { DIFFICULTY_PARAMS, SIM_PARAMS } from '../src/sim/params.js';

const vectors = [
  [0x00000000, 0], [0x00123456, 0], [0x01003456, 0], [0x02000056, 0],
  [0x03000000, 0], [0x04000000, 0], [0x00923456, 0], [0x01803456, 0],
  [0x02800056, 0], [0x03800000, 0], [0x04800000, 0],
  [0x01123456, 0x01120000], [0x02123456, 0x02123400], [0x03123456, 0x03123456],
  [0x04123456, 0x04123456], [0x05009234, 0x05009234], [0x20123456, 0x20123456],
] as const;

it.each(vectors)('canonicalizes Core compact vector %i to %i', (input, output) => {
  expect(targetToBits(bitsToTarget(input))).toBe(output);
  expect(targetToBits(bitsToTarget(output))).toBe(output);
});

it('normalizes the sign bit, truncates, and bounds the target', () => {
  expect(targetToBits(0x80n)).toBe(0x02008000);
  expect(targetToBits(0x12345678n)).toBe(0x04123456);
  expect(targetToBits((1n << 256n) - 1n)).toBe(0x2100ffff);
  for (const target of [-1n, 1n << 256n]) expect(() => targetToBits(target)).toThrow(RangeError);
  for (const bits of [0x01fedcba, 0x04923456, 0xff123456]) {
    expect(() => bitsToTarget(bits)).toThrow(RangeError);
  }
});

it.each([
  [9000, 0x2000ffff, 0x2000efff], [9600, 0x2000ffff, 0x2000ffff],
  [2400, 0x2000ffff, 0x1f3fffc0], [1, 0x2000ffff, 0x1f3fffc0],
  [-10, 0x2000ffff, 0x1f3fffc0], [38400, 0x2000ffff, 0x2003fffc],
  [1000000000, 0x2000ffff, 0x2003fffc], [38400, 0x201fffff, 0x207ffffc],
  [38400, 0x207fffff, 0x207fffff],
])('retargets span %i from %i to %i', (span, bits, expected) => {
  expect(nextTarget(bits, span, DIFFICULTY_PARAMS)).toBe(expected);
});

it.each([
  [1261130161, 1262152739, 0x1d00ffff, 0x1d00d86a],
  [1712783853, 1713969900, 0x17034219, 0x170331db],
])('reproduces a real mainnet retarget from %i to %i', (first, last, bits, expected) => {
  const params = { ...DIFFICULTY_PARAMS, powTargetTimespan: 1209600, powLimit: (1n << 224n) - 1n };
  expect(nextTarget(bits, last - first, params)).toBe(expected);
});

it('multiplies before floor division and leaves regtest alone', () => {
  const params = { ...DIFFICULTY_PARAMS, powTargetTimespan: 6, blockSpacing: 1 };
  expect(nextTarget(targetToBits(17n), 5, params)).toBe(targetToBits(14n));
  expect(nextTarget(SIM_PARAMS.bits, 1, SIM_PARAMS)).toBe(SIM_PARAMS.bits);
  expect(difficultyRatio(0x2000ffff, 0x1f3fffc0)).toBe(4);
  expect(difficultyRatio(0x1f3fffc0, 0x2000ffff)).toBe(0.25);
  expect(() => difficultyRatio(0, 0)).toThrow(RangeError);
});

it('rejects invalid timespans, spacings and nonintegral spans', () => {
  for (const powTargetTimespan of [0, -1, 9601, Infinity, 9600.5]) {
    expect(() => nextTarget(0x2000ffff, 9000, { ...DIFFICULTY_PARAMS, powTargetTimespan }))
      .toThrow(RangeError);
  }
  for (const blockSpacing of [0, -1, 0.5, Infinity]) {
    expect(() => nextTarget(0x2000ffff, 9000, { ...DIFFICULTY_PARAMS, blockSpacing }))
      .toThrow(RangeError);
  }
  expect(() => nextTarget(0x2000ffff, 1.5, DIFFICULTY_PARAMS)).toThrow(RangeError);
});
