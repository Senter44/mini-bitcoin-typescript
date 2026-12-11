import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { readFixture } from './script-fixtures.js';
import { runHtlc, htlcSteps } from '../src/sim/htlc-story.js';
import { htlcResults } from '../src/sim/htlc-results.js';
import { htlcScript } from '../src/htlc.js';
import { hexToBytes } from '../src/bytes.js';

const expected = (readFixture('scripts') as { story: Record<string, unknown> }).story;
it('reproduces every independently computed payment, block, try, address, trace and final balance', () => {
  const start = performance.now();
  const steps = runHtlc();
  const elapsed = performance.now() - start;
  expect(elapsed).toBeLessThan(5000);
  const result = htlcResults(steps);
  for (const name of ['people', 'htlcs', 'payments', 'blocks', 'tries', 'final']) {
    expect(result[name as keyof typeof result], name).toEqual(expected[name]);
  }
  const traces = expected.trace as Record<string, unknown>;
  expect(result.trace.claim).toEqual(traces.claim);
  expect(result.trace.refund).toEqual(traces.refund);
  const doc = JSON.parse(readFileSync(new URL('../docs/htlc-results.json', import.meta.url), 'utf8')) as
    Record<string, unknown>;
  for (const name of ['people', 'payments', 'blocks', 'tries', 'final']) {
    expect(doc[name], `saved ${name}`).toEqual(result[name as keyof typeof result]);
  }
  for (const [name, contract] of Object.entries(result.htlcs)) {
    const saved = (doc.htlcs as Record<string, { script: string[] }>)[name]!;
    expect({ ...saved, script: saved.script.join('') }).toEqual(contract);
  }
  expect(steps.filter(s => !s.milestone).map(s => s.height))
    .toEqual(Array.from({ length: 100 }, (_, i) => i + 1));
  for (const step of steps) {
    expect(Object.isFrozen(step)).toBe(true);
    expect(step.summary.split(/\s+/u).length).toBeLessThanOrEqual(15);
  }
  const generator = htlcSteps();
  expect(generator.next().value?.height).toBe(1);
  expect(generator.next().value?.height).toBe(2);
  console.log(`runHtlc: ${elapsed.toFixed(1)} ms`);
}, 30000);

it('validates HTLC parameter widths', () => {
  const options = { hash: new Uint8Array(32), senderPkh: new Uint8Array(20),
    receiverPkh: new Uint8Array(20), expiry: 112n };
  for (const field of ['hash', 'senderPkh', 'receiverPkh']) {
    expect(() => htlcScript({ ...options, [field]: hexToBytes('00') })).toThrow();
  }
});
