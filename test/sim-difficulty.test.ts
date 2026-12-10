import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { runDifficulty, difficultySteps } from '../src/sim/difficulty-story.js';
import { runUpgrade, bitsToTarget } from '../src/index.js';
import { DIFFICULTY_PARAMS } from '../src/sim/params.js';

it('runs every phase, clamps the crash, and freezes N2 at the first warp boundary', () => {
  const start = performance.now();
  const steps = runDifficulty();
  expect(performance.now() - start).toBeLessThan(5000);
  const at = (id: string) => steps.find(s => s.id === id)!;
  expect(steps.filter(s => s.milestone).map(s => s.id)).toEqual([
    'start', 'steady', 'faster', 'adjusted', 'crash', 'clamped', 'recovered',
    'warp', 'boundary', 'runaway', 'final', 'checks',
  ]);
  expect(at('start').nodes.map(n => n.difficulty)).toEqual([1, 1]);
  expect(new Set(at('start').nodes.map(n => n.hash)).size).toBe(1);
  const blocks = steps.flatMap(s => s.block ? [s.block] : []);
  expect(blocks.map(b => b.height)).toEqual(Array.from({ length: 144 }, (_, i) => i + 1));
  expect(blocks.filter(b => b.height < 16).every(b => b.hashrate === 256)).toBe(true);
  expect(blocks.filter(b => b.height >= 16 && b.height < 48).every(b => b.hashrate === 512)).toBe(true);
  expect(blocks.filter(b => b.height >= 48).every(b => b.hashrate === 32)).toBe(true);
  expect(steps.filter(s => s.block && s.block.height <= 111).every(s => s.nodes.every(n => n.ok))).toBe(true);
  const clamp = at('clamped').retargets.find(r => r.height === 64)!;
  expect(clamp.span).toBeGreaterThan(38400);
  expect(clamp.clampedSpan).toBe(38400);
  expect(clamp.factor).toBeCloseTo(0.25, 5);
  expect(at('boundary').nodes[1]).toMatchObject({ height: 111, code: 'time-timewarp-attack', ok: false });
  for (const step of steps.filter(s => s.block && s.block.height > 112)) {
    expect(step.nodes[1]).toMatchObject({ height: 111, code: 'prev-blk-not-found', ok: false });
    expect(step.nodes[1]!.hash).toBe(at('warp').nodes[1]!.hash);
  }
  expect(at('final').nodes[0]!.difficulty).toBeLessThan(1);
  expect(at('final').block!.clock - at('final').block!.time).toBeGreaterThan(3600);
  expect(bitsToTarget(at('final').nodes[0]!.bits)).toBeLessThanOrEqual(DIFFICULTY_PARAMS.powLimit);
  expect(at('checks').checks.map(c => c.code)).toEqual([
    'bad-diffbits', 'high-hash', 'time-too-old', 'time-too-new', 'accepted',
  ]);
  expect(at('checks').checks.every(c => c.unchanged)).toBe(true);
  expect(at('checks').checks[3]!.hash).toBe(at('checks').checks[4]!.hash);
  for (const step of steps) {
    expect(Object.isFrozen(step)).toBe(true);
    expect(step.summary.split(/\s+/u).length).toBeLessThanOrEqual(15);
  }
});

it('reports measured same-period averages and retarget factors with one yield per block', () => {
  const steps = [...difficultySteps()];
  const blocks = steps.flatMap(s => s.block ? [s.block] : []);
  const final = steps.at(-1)!;
  expect(final.periods).toHaveLength(9);
  for (const row of final.periods) {
    const group = blocks.filter(b => Math.floor(b.height / 16) === row.period);
    const first = row.period === 0 ? { clock: DIFFICULTY_PARAMS.genesisTime,
      time: DIFFICULTY_PARAMS.genesisTime } : group[0]!;
    const last = group.at(-1)!;
    expect(row.realMinutes).toBe((last.clock - first.clock) / 15 / 60);
    expect(row.headerMinutes).toBe((last.time - first.time) / 15 / 60);
    expect(row.bits).toBe(group[0]!.bits);
    expect(row.difficulty).toBeCloseTo(Number(bitsToTarget(DIFFICULTY_PARAMS.bits)) /
      Number(bitsToTarget(row.bits!)), 6);
  }
  expect(final.periods[7]!.headerMinutes).toBeGreaterThan(final.periods[7]!.realMinutes!);
  for (const b of blocks.filter(b => b.height >= 97 && b.height % 16 === 15)) {
    expect(b.time).toBe(b.clock + 7200);
  }
  const file = new URL('../docs/difficulty-results.json', import.meta.url);
  const measured = JSON.parse(readFileSync(file, 'utf8'));
  expect(final.periods).toEqual(measured.periods);
  expect(final.retargets).toEqual(measured.retargets);
  for (const [height, hash] of Object.entries(measured.hashes)) {
    expect(blocks.find(b => b.height === Number(height))!.hash).toBe(hash);
  }
});

it('preserves all milestone 9 recorded hashes, payments, nodes and rejection results', () => {
  const measured = JSON.parse(readFileSync(new URL('../docs/upgrade-results.json', import.meta.url), 'utf8'));
  const steps = runUpgrade();
  expect(Object.fromEntries(steps.flatMap(s => s.block ? [[s.block.label, s.block.hash]] : [])))
    .toEqual(measured.hashes);
  expect(steps.find(s => s.id === 'pay')!.payment).toEqual(measured.payment);
  expect(steps.flatMap(s => s.block && s.block.height >= 102 ? [s.block] : []))
    .toEqual(measured.forkBlocks);
  expect(steps.at(-1)!.periods.map(p => ({ period: p.period, count: p.count,
    state: p.state, mined: p.cells.length }))).toEqual(measured.periods);
  expect(steps.find(s => s.id === 'active')!.nodes[0]!.height).toBe(measured.activationHeight);
  expect(steps.at(-1)!.nodes).toEqual(measured.final);
  expect(steps.at(-1)!.cheats).toEqual(measured.cheats);
}, 30000);
