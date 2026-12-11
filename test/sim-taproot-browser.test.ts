import { expect, it, vi } from 'vitest';
vi.mock('node:crypto', () => import('../playground/node-crypto-browser.js'));
import { readFileSync } from 'node:fs';
import { taprootSteps } from '../src/sim/taproot-story.js';

it('reproduces the complete Taproot result with browser hashes and yields through setup', () => {
  const generator = taprootSteps();
  expect(generator.next().value?.id).toBe('keys');
  const heights: number[] = [];
  let final;
  for (const step of generator) {
    if (step.phase === 'setup') heights.push(step.height);
    final = step;
  }
  expect(heights).toEqual(Array.from({ length: 100 }, (_, i) => i + 1));
  const expected = JSON.parse(readFileSync(new URL('../docs/taproot-results.json', import.meta.url), 'utf8'));
  expect(final).toEqual(expected);
}, 60000);
