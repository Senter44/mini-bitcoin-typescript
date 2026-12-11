import { expect, it, vi } from 'vitest';
vi.mock('node:crypto', () => import('../playground/node-crypto-browser.js'));
import { timelockSteps } from '../src/sim/timelock-story.js';
import { compareTimelockResults } from './sim-timelock-results.js';

it('reproduces every result with browser hashes, yielding once per setup block', () => {
  const steps = [...timelockSteps()];
  expect(steps.filter(s => !s.milestone).map(s => s.height))
    .toEqual(Array.from({ length: 100 }, (_, i) => i + 1));
  compareTimelockResults(steps);
}, 60000);
