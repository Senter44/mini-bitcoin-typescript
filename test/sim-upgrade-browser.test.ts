import { expect, it, vi } from 'vitest';
vi.mock('node:crypto', () => import('../playground/node-crypto-browser.js'));
import { readFileSync } from 'node:fs';
import { upgradeSteps } from '../src/index.js';

it('runs the upgrade with browser hashes, yielding each mined block', () => {
  const generator = upgradeSteps();
  expect(generator.next().value?.id).toBe('start');
  const hashes: Record<string, string> = {};
  let mined = 0;
  let final;
  for (const step of generator) {
    if (step.block) { mined++; hashes[step.block.label] = step.block.hash; }
    final = step;
  }
  const measured = JSON.parse(readFileSync(new URL('../docs/upgrade-results.json', import.meta.url), 'utf8'));
  expect(hashes).toEqual(measured.hashes);
  expect(mined).toBe(108);
  expect(final!.nodes.map(n => n.bob)).toEqual(['1000000', '1000000', '1000000']);
  expect(final!.cheats.every(c => c.unchanged)).toBe(true);
}, 60000);
