import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { runDifficulty } from '../src/sim/difficulty-story.js';

it('keeps all milestone 10 period, retarget, hash, node and check numbers unchanged', () => {
  const file = new URL('../docs/difficulty-results.json', import.meta.url);
  const expected = JSON.parse(readFileSync(file, 'utf8'));
  const steps = runDifficulty();
  const final = steps.at(-1)!;
  expect(final.periods).toEqual(expected.periods);
  expect(final.retargets).toEqual(expected.retargets);
  expect(final.nodes).toEqual(expected.nodes);
  expect(final.checks).toEqual(expected.checks);
  for (const [height, hash] of Object.entries(expected.hashes)) {
    expect(steps.find(s => s.block?.height === Number(height))!.block!.hash).toBe(hash);
  }
});

// Milestones 8 and 9 compare their recorded results in sim-upgrade/difficulty tests.
// Byte preservation is checked separately in the report, avoiding platform line-ending assumptions here.
