import { readFileSync } from 'node:fs';
import { expect } from 'vitest';
import type { TimelockStep } from '../src/sim/timelock-data.js';

export function compareTimelockResults(steps: readonly TimelockStep[]): void {
  const file = new URL('../docs/timelock-results.json', import.meta.url);
  const expected = JSON.parse(readFileSync(file, 'utf8'));
  const ms = steps.filter(s => s.milestone);
  expect(ms.at(-1)!.vault).toEqual(expected.vault);
  expect(ms.map(s => [s.phase, s.beforeHeight, s.height, s.mtp, s.mempool])).toEqual(expected.steps);
  expect(ms.flatMap(s => s.payments).map(p =>
    [p.name, p.txid, p.vsize, p.weight, p.fee, p.outputs, p.witness])).toEqual(expected.payments);
  expect(ms.flatMap(s => s.blocks).map(b => [b.height, b.weight, b.contents])).toEqual(expected.blocks);
  expect(ms.flatMap(s => s.tries.map(t => [s.phase, t.label, t.height, t.mtp, t.code, t.reason,
    t.detail, t.payment.txid, t.payment.vsize, t.payment.weight, t.payment.fee]))).toEqual(expected.tries);
}
