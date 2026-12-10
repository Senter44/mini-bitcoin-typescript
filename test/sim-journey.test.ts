import { expect, it } from 'vitest';
import { runJourney } from '../src/index.js';

it('plays the complete deterministic payment journey twice', () => {
  const steps = runJourney();
  const again = runJourney();
  expect(steps).toEqual(again);
  const at = (id: string) => steps.find(s => s.id === id)!;
  expect(at('setup').nodes.map(n => n.height)).toEqual([110, 110, 110]);
  expect(at('fund').balances.alice).toBe('1000000');
  expect(at('bob').values.address).toMatch(/^bcrt1q/);
  expect(at('alice').payments[0]).toMatchObject({ fee: '987', change: '699013', estimatedVsize: 141 });
  expect(at('alice').payments[0]!.vsize).toBeLessThanOrEqual(141);
  expect(at('nodes').nodes.every(n => n.ok)).toBe(true);
  expect(at('busy').payments.map(p => p.coinHeights)).toEqual([[2], [3], [4], [5], [6]]);
  expect(at('miner').values.coinbase).toBe('5000010857');
  expect(at('miner').values.waiting).toBe('busy-1');
  expect(at('miner').blocks[0]!.weight).toBeLessThanOrEqual(4000);
  expect(at('check').confirmations).toBe(1);
  expect(at('check').balances.bob).toBe('300000');
  expect(at('wait').confirmations).toBe(3);
  expect(at('wait').nodes.map(n => n.mempool)).toEqual([0, 0, 0]);
  expect(at('race').nodes[0]!.hash).not.toBe(at('race').nodes[1]!.hash);
  expect(at('race').nodes[1]!.hash).toBe(at('race').nodes[2]!.hash);
  expect(at('settle').nodes.map(n => n.height)).toEqual([116, 116, 116]);
  expect(new Set(at('settle').nodes.map(n => n.hash)).size).toBe(1);
  expect(at('settle').nodes.map(n => n.returned.length)).toEqual([0, 1, 1]);
  expect(at('settle').nodes.map(n => n.mempool)).toEqual([0, 1, 1]);
  expect(at('settle').confirmations).toBe(5);
  expect(at('cheats').cheats.map(c => c.code)).toEqual([
    'bad-txns-inputs-missingorspent', 'script-verify-failed', 'bad-cb-amount', 'high-hash',
    'bad-txns-premature-spend-of-coinbase', 'bad-txns-inputs-duplicate', 'bad-txns-inputs-missingorspent',
  ]);
  expect(at('cheats').cheats.every(c => c.unchanged && !c.ok)).toBe(true);
  expect(at('cheats').balances).toMatchObject({ bob: '300000', alice: '699013' });
  for (const step of steps) expect(step.summary.split(/\s+/u).length).toBeLessThanOrEqual(15);
}, 60000);
