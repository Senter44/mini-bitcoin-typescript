import { expect, it, vi } from 'vitest';
vi.mock('node:crypto', () => import('../playground/node-crypto-browser.js'));
import { journeySteps } from '../src/index.js';

it('runs the shared journey with browser hashes and yields setup incrementally', () => {
  const generator = journeySteps();
  expect(generator.next().value?.id).toBe('genesis');
  const hashes: Record<string, string> = {};
  const milestones: string[] = [];
  let final;
  for (const step of generator) {
    if (step.values.milestone === 'true') milestones.push(step.values.progress!);
    for (const block of step.blocks) hashes[block.label] = block.hash;
    final = step;
  }
  expect(milestones).toEqual(Array.from({ length: 11 }, (_, i) => `${(i + 1) * 10}/110`));
  expect(hashes['112']).toBe('00bdff15cbbb72d65c01596602b9458a3afa0cb93156840bf690415ece4dcab1');
  expect(hashes['115a']).toBe('00a7b8122aff18a97e92fbbae94f8c53c734dbb2a78653e7fd4136acf2a31915');
  expect(hashes['115b']).toBe('00410dd01e375792c17a9811ab1375af4acd9a91a6e71e58426e6a5d6c8359aa');
  expect(hashes['116']).toBe('005971247645273d5e932b717e29d28fbe734f0b96dea8d66719c5b039541b8e');
  expect(final!.balances).toEqual({ alice: '699013', bob: '300000' });
  expect(final!.cheats.every(c => c.unchanged)).toBe(true);
}, 60000);
