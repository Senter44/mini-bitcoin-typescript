import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { runTaproot } from '../src/sim/taproot-story.js';

it('runs the Taproot story with exact fees, sizes, reveals, checks and setup yields', () => {
  const start = performance.now();
  const steps = runTaproot();
  expect(performance.now() - start).toBeLessThan(5000);
  expect(steps.filter(s => s.milestone).map(s => s.id)).toEqual([
    'keys', 'tree', 'address', 'setup', 'funded', 'key-path', 'backup-leaf',
    'two-keys-leaf', 'sizes', 'checks',
  ]);
  expect(steps.filter(s => s.phase === 'setup').map(s => s.height))
    .toEqual(Array.from({ length: 100 }, (_, i) => i + 1));
  const final = steps.at(-1)!;
  expect(final.address).toBe('bcrt1pgtzqh6f2yu3m4tm83es9qevvch00vqyd5nh2jkw6jle8zn2x306sx9f0mr');
  expect(final.funding).toMatchObject({ vsize: 239, fee: '2390', change: '4699997610' });
  expect(final.spends.map(s => [s.height, s.witness, s.weight, s.vsize, s.fee, s.received])).toEqual([
    [102, [64], 396, 99, '990', '99999010'],
    [103, [64, 34, 65], 497, 125, '1250', '99998750'],
    [104, [64, 64, 70, 65], 598, 150, '1500', '99998500'],
  ]);
  expect(final.spends.map(s => s.witnessBytes)).toEqual([66, 167, 268]);
  expect(final.comparison!.vsize).toBe(110);
  expect(final.spends.map(s => [s.reveal.internalKey, s.reveal.backup, s.reveal.twoKeys])).toEqual([
    ['hidden', 'hidden', 'hidden'], ['shown', 'shown', 'hash only'], ['shown', 'hash only', 'shown'],
  ]);
  expect(final.tree.leafHashes).toEqual([
    'd05c4ef17dc8280a4bc456e556d85dbd504386cd92929f318e7460b007cccc94',
    '80d8edd3ff50e26366c2331cc717ca6753213f668015317ddad3ac1a7cc5daa3',
  ]);
  expect(final.tree.root).toBe('92a21ab0c95915907d64318c81102664f376ea7d7f1f10291bdf7200314c922f');
  expect(final.tweak).toBe('1acd741cc0f100f9afbf375ddaf0c9dc6d36f6f06a6305c2813c3c48036ceffd');
  expect(final.outputKey).toBe('42c40be92a2723baaf678e6050658cc5def6008da4eea959da97f2714d468bf5');
  expect(final.parity).toBe(0);
  expect([71, 72]).toContain(final.comparison!.signatureLength);
  expect(final.checks.map(c => c.reason)).toEqual([
    'Invalid Schnorr signature', 'Invalid Schnorr signature', 'Invalid Schnorr signature size',
    'Invalid Schnorr signature hash type', 'Witness program hash mismatch',
    'Script evaluated without error but finished with a false/empty top stack element',
    'Invalid Taproot control block size',
  ]);
  expect(final.checks.every(c => c.code === 'script-verify-failed' && c.unchanged && !c.ok)).toBe(true);
  for (const step of steps) {
    expect(Object.isFrozen(step)).toBe(true);
    expect(step.summary.split(/\s+/u).length).toBeLessThanOrEqual(15);
  }
  const file = new URL('../docs/taproot-results.json', import.meta.url);
  expect(final).toEqual(JSON.parse(readFileSync(file, 'utf8')));
}, 15000);
