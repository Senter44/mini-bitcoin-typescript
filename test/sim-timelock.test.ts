import { beforeAll, expect, it } from 'vitest';
import { runTimelocks, timelockSteps } from '../src/sim/timelock-story.js';
import { compareTimelockResults } from './sim-timelock-results.js';
let steps: ReturnType<typeof runTimelocks>;
let elapsed: number;
beforeAll(() => {
  const start = performance.now(); steps = runTimelocks(); elapsed = performance.now() - start;
});

it('yields setup blocks and reproduces the independently specified story numbers', () => {
  expect(elapsed).toBeLessThan(5000);
  expect(steps.filter(s => s.milestone).map(s => s.phase))
    .toEqual(['setup', 'stuck', 'bump', 'confirmed', 'post-dated', 'date-lock', 'vault', 'backup', 'heir']);
  expect(steps.at(-1)!.height).toBe(126);
  compareTimelockResults(steps);
  for (const step of steps) {
    expect(Object.isFrozen(step)).toBe(true);
    expect(step.summary.split(/\s+/u).length).toBeLessThanOrEqual(15);
  }
  const payments = steps.flatMap(s => s.payments);
  for (const [name, id, size, fee] of [
    ['funding', '9c17b64e74820bd6667f7585efebe16608f16a9d8febd9f924263a37655a22f7', 451, '4510'],
    ['Alice A', '925530d221c441aa429f25c1e55e3cabcbc9a28da26e2b012ee8a0ca12af82a9', 141, '705'],
    ['Alice B', '4fbba09142d9dfc0de8b871a3dddaf1465af72f98db88b9149fa218df213994d', 141, '3525'],
    ['vault funding', 'c18ffd5d119a8cdc206edc8a7b60da3796b707e831948d65a2590bfb65216420', 196, '1960'],
  ] as const) expect(payments.find(p => p.name === name)).toMatchObject({ txid: id, vsize: size, fee });
  expect(steps.at(-1)!.vault.address)
    .toBe('bcrt1p2j7fz9cu0npqy4hqyjr76cpq395dhkkrgkqz2hy9yrja3sztwd8qr2gey6');
  const generator = timelockSteps();
  expect(generator.next().value?.height).toBe(1);
  expect(generator.next().value?.height).toBe(2);
}, 30000);

it('matches every independently specified block, boundary and failed try', () => {
  const at = (phase: string) => steps.find(s => s.id === phase)!;
  expect(at('stuck').blocks[0]).toMatchObject({ weight: 2588,
    contents: ['coinbase', 'crowd 5', 'crowd 6', 'crowd 1'] });
  expect(at('confirmed').blocks.map(b => b.contents))
    .toEqual([['coinbase', 'Alice B', 'crowd 2', 'crowd 3'], ['coinbase', 'crowd 4']]);
  expect(at('bump').queue.at(-1)).toMatchObject({ name: 'Alice A', status: 'replaced' });
  expect(at('bump').queue[0]).toMatchObject({ name: 'Alice B', status: 'pending' });
  expect(at('bump').tries.map(t => t.code))
    .toEqual(['insufficient fee', 'insufficient fee', 'replacement-failed', 'insufficient fee']);
  expect(at('bump').tries[2]!.payment).toMatchObject({ vsize: 209, weight: 833, fee: '950' });
  expect(at('post-dated').tries.map(t => [t.height, t.code])).toEqual([
    [104, 'non-final'], [104, 'bad-txns-nonfinal'], [104, 'accepted'],
    [106, 'non-final'], [107, 'accepted'],
  ]);
  expect(at('date-lock').tries.map(t => [t.height, t.mtp, t.code])).toEqual([
    [108, 1767287400, 'non-final'], [108, 1767287400, 'bad-txns-nonfinal'],
    [113, 1767290400, 'non-final'], [114, 1767291000, 'accepted'],
  ]);
  expect(at('vault').payments[0]!.outputs).toEqual(['250000', '250000', '98040']);
  expect(at('backup').payments[0]).toMatchObject({ vsize: 125, fee: '1250', witness: [64, 37, 65] });
  expect(at('heir').payments[0]).toMatchObject({ vsize: 126, fee: '1260', witness: [64, 38, 65] });
  expect(at('backup').tries.map(t => t.code)).toEqual(['non-BIP68-final', 'bad-txns-nonfinal',
    'script-verify-failed', 'script-verify-failed', 'script-verify-failed', 'non-BIP68-final', 'accepted']);
  expect(at('heir').tries.map(t => t.code)).toEqual(['script-verify-failed', 'script-verify-failed',
    'script-verify-failed', 'non-final', 'accepted']);
  expect(steps.flatMap(s => s.tries).filter(t => t.code === 'script-verify-failed')
    .every(t => t.detail === 'Locktime requirement not satisfied')).toBe(true);
});
