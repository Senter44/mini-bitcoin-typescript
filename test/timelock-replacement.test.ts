import { expect, it } from 'vitest';
import { checkReplacement, compareDiagrams } from '../src/sim/replacement.js';

const chunks = (pairs: readonly (readonly number[])[]) =>
  pairs.map(p => ({ fee: BigInt(p[0]!), size: BigInt(p[1]!) }));
it.each([
  [[[706, 561]], [[705, 561]], 'better'], [[[705, 561]], [[705, 561]], 'equal'],
  [[[950, 833]], [[705, 561]], 'unordered'], [[[1045, 832]], [[705, 561]], 'unordered'],
  [[[100, 400]], [[200, 400]], 'worse'], [[[846, 561]], [[705, 561]], 'better'],
  [[[3000, 600]], [[1000, 400], [500, 400]], 'better'],
  [[[1600, 900]], [[1000, 400], [500, 400]], 'unordered'],
  [[[1100, 400]], [[1000, 400], [500, 400]], 'unordered'],
] as const)('compares the complete weight diagram %j vs %j', (next, old, result) => {
  expect(compareDiagrams(chunks(next), chunks(old))).toBe(result);
});

it('requires both total fees and the inclusive incremental boundary', () => {
  const old = [{ fee: 705n, weight: 561 }];
  expect(checkReplacement({ fee: 846n, weight: 561 }, old)).toEqual({ ok: true });
  for (const fee of [704n, 705n, 845n]) {
    expect(checkReplacement({ fee, weight: 561 }, old)).toMatchObject({ code: 'insufficient fee' });
  }
  expect(checkReplacement({ fee: 950n, weight: 833 }, old)).toMatchObject({ code: 'replacement-failed' });
  const many = Array.from({ length: 100 }, () => ({ fee: 1n, weight: 400 }));
  expect(checkReplacement({ fee: 10000n, weight: 400 }, many)).toEqual({ ok: true });
  expect(checkReplacement({ fee: 10000n, weight: 400 }, [...many, many[0]!]))
    .toMatchObject({ code: 'too many potential replacements' });
  expect(compareDiagrams([], [])).toBe('equal');
  expect(compareDiagrams(chunks([[1, 4]]), [])).toBe('better');
  expect(compareDiagrams([], chunks([[1, 4]]))).toBe('worse');
});

it('uses exact products beyond Number precision and sorts conflicts without mutating them', () => {
  const huge = 2n ** 70n;
  expect(compareDiagrams([{ fee: huge + 1n, size: huge }], [{ fee: huge, size: huge }])).toBe('better');
  const old = Object.freeze([{ fee: 500n, weight: 400 }, { fee: 1000n, weight: 400 }]);
  expect(checkReplacement({ fee: 1600n, weight: 900 }, old)).toMatchObject({ code: 'insufficient fee' });
  expect(checkReplacement({ fee: 2000n, weight: 900 }, old)).toMatchObject({ code: 'replacement-failed' });
  expect(checkReplacement({ fee: 3000n, weight: 600 }, old)).toEqual({ ok: true });
  expect(old[0]!.fee).toBe(500n);
  expect(checkReplacement({ fee: 3000n, weight: 600 }, [old[1]!, old[1]!])).toEqual({ ok: true });
});
