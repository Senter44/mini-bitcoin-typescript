import { expect, it, vi } from 'vitest';
vi.mock('node:crypto', () => import('../playground/node-crypto-browser.js'));
import { readFileSync } from 'node:fs';
import { difficultySteps } from '../src/sim/difficulty-story.js';

it('replays the difficulty story using browser hashes and yields each block', () => {
  const generator = difficultySteps();
  expect(generator.next().value?.id).toBe('start');
  const hashes: Record<string, string> = {};
  let count = 0;
  let last;
  for (const step of generator) {
    if (step.block) { count++; hashes[step.block.height] = step.block.hash; }
    last = step;
  }
  const file = new URL('../docs/difficulty-results.json', import.meta.url);
  const expected = JSON.parse(readFileSync(file, 'utf8'));
  expect(count).toBe(144);
  for (const [height, hash] of Object.entries(expected.hashes)) expect(hashes[height]).toBe(hash);
  expect(last!.periods).toEqual(expected.periods);
  expect(last!.retargets).toEqual(expected.retargets);
  expect(last!.nodes).toEqual(expected.nodes);
  expect(last!.checks).toEqual(expected.checks);
}, 60000);
