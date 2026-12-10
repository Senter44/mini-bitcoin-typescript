import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { runUpgrade, runJourney } from '../src/index.js';

it('plays each upgrade step, heals a soft fork, and permanently splits a hard fork', () => {
  const started = performance.now();
  const steps = runUpgrade();
  expect(performance.now() - started).toBeLessThan(5000);
  const at = (id: string) => steps.find(s => s.id === id)!;
  expect(at('start').nodes.map(n => n.ruleset)).toEqual(['segwit', 'segwit', 'legacy']);
  expect(new Set(at('start').nodes.map(n => n.hash)).size).toBe(1);
  expect(at('defined').periods[0]).toMatchObject({ state: 'DEFINED', count: 0 });
  expect(at('started').periods[1]).toMatchObject({ state: 'STARTED', count: 8 });
  expect(at('short').periods[2]).toMatchObject({ state: 'STARTED', count: 11 });
  expect(at('locked').periods[3]).toMatchObject({ state: 'STARTED', count: 12 });
  expect(at('grace').periods[4]).toMatchObject({ state: 'LOCKED_IN', count: 12 });
  expect(at('active').nodes.map(n => n.state)).toEqual(['ACTIVE', 'ACTIVE', null]);
  expect(at('active').nodes.map(n => n.height)).toEqual([80, 80, 80]);
  expect(at('mature').nodes.map(n => n.height)).toEqual([100, 100, 100]);
  const pay = at('pay');
  expect(pay.payment).toMatchObject({ fee: '282', change: '4998999718', strippedBytes: 113 });
  expect(pay.payment!.bytes).toBeGreaterThan(220);
  expect(pay.payment!.txid).not.toBe(pay.payment!.wtxid);
  expect(pay.payment!.legacyTxid).toBe(pay.payment!.txid);
  expect(pay.payment!.legacyWtxid).toBe(pay.payment!.txid);
  expect(pay.events.filter(e => e.kind === 'tx').map(e => e.code))
    .toEqual(['accepted', 'accepted', 'bad-txns-nonstandard-inputs']);
  expect(pay.nodes.every(n => n.ok)).toBe(true);
  expect(at('theft').nodes.map(n => n.code))
    .toEqual(['script-verify-failed', 'script-verify-failed', 'accepted']);
  expect(at('theft').nodes.map(n => n.bob)).toEqual(['1000000', '1000000', '0']);
  expect(at('heal-tie').nodes[2]!.hash).toBe(at('theft').nodes[2]!.hash);
  expect(at('heal').nodes[2]).toMatchObject({ dropped: 1, added: 2, returned: 0, mempool: 0 });
  expect(new Set(at('heal').nodes.map(n => n.hash)).size).toBe(1);
  expect(at('heal').nodes.map(n => n.bob)).toEqual(['1000000', '1000000', '1000000']);
  const hard = at('hardfork');
  expect(hard.nodes.map(n => n.code)).toEqual(['bad-blk-length', 'accepted', 'bad-blk-length']);
  expect(hard.block!.strippedBytes).toBeGreaterThan(1000000);
  expect(hard.block!.weight).toBeLessThanOrEqual(8000000);
  expect(at('split-first').nodes[1]!.code).toBe('fork-block-too-small');
  expect(at('split-longer').nodes[1]!.code).toBe('prev-blk-not-found');
  expect(at('split').nodes.map(n => n.code))
    .toEqual(['prev-blk-not-found', 'accepted', 'prev-blk-not-found']);
  const final = at('cheats');
  expect(final.nodes.map(n => n.height)).toEqual([105, 105, 105]);
  expect(final.nodes[0]!.hash).toBe(final.nodes[2]!.hash);
  expect(final.nodes[0]!.hash).not.toBe(final.nodes[1]!.hash);
  expect(final.nodes.map(n => n.bob)).toEqual(['1000000', '1000000', '1000000']);
  expect(final.cheats.map(c => c.code)).toEqual([
    'unexpected-witness', 'no-witness-yet', 'script-verify-failed',
    'bad-txns-nonstandard-inputs', 'decode-failed',
  ]);
  expect(final.cheats.every(c => c.unchanged)).toBe(true);
  expect(final.periods.map(p => p.count)).toEqual([0, 8, 11, 12, 12, 0, 0]);
  expect(steps.filter(s => s.block).length).toBe(108);
  for (const step of steps) expect(step.summary.split(/\s+/u).length).toBeLessThanOrEqual(15);
}, 30000);

it('preserves every recorded milestone 8 hash, nonce, payment and final result', () => {
  const file = new URL('../docs/simulation-results.json', import.meta.url);
  const expected = JSON.parse(readFileSync(file, 'utf8'));
  const steps = runJourney();
  const blocks = steps.flatMap(s => s.blocks).map(b =>
    [b.label, b.height, b.hash, b.nonce, b.tries, b.extraNonce, b.weight]);
  expect(blocks).toEqual(expected.blocks);
  const payments = [...new Map(steps.flatMap(s => s.payments).map(p => [p.name, p])).values()];
  expect(payments).toEqual(expected.payments);
  const final = steps.at(-1)!;
  expect(final.balances).toEqual(expected.final.balances);
  expect(final.confirmations).toBe(expected.final.confirmations);
  expect(final.cheats).toEqual(expected.final.cheats);
  expect(final.nodes.map(({ name, height, hash, mempool }) => ({ name, height, hash, mempool })))
    .toEqual(expected.final.nodes);
}, 30000);
