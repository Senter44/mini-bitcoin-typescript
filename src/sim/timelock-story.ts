import { txid } from '../transaction.js';
import type { Transaction } from '../transaction.js';
import { createNode, tip } from './chain.js';
import { makeGenesis } from './genesis.js';
import { SIM_PARAMS } from './params.js';
import { buildTaprootSpend } from './taproot-wallet.js';
import { fundOutputs, recordPayment, timelockCoin, timelockMine, timelockPlan,
  timelockQueue, timelockStep } from './timelock-data.js';
import type { TimelockContext, TimelockStep } from './timelock-data.js';
import { timelockTry } from './timelock-tries.js';
import { coinsFor } from './utxo.js';
import type { Spendable } from './utxo.js';
import { buildPayment, signPayment } from './wallet.js';
import type { PaymentOptions } from './wallet.js';
export type { TimelockStep, TimelockPayment, TimelockBlock, TimelockQueue } from './timelock-data.js';
export type { TimelockTry } from './timelock-tries.js';

function payment(ctx: TimelockContext, coins: readonly Spendable[], options: Partial<PaymentOptions> = {}) {
  const { alice, bob } = ctx.plan.people;
  const p = buildPayment(coins, { amount: 100000n, rate: 10n, payeeScript: bob.script,
    changeScript: alice.script, ...options });
  return { tx: signPayment(p, alice.key), fee: p.fee };
}

function initialFunding(ctx: TimelockContext) {
  const { people } = ctx.plan;
  const coin = coinsFor(tip(ctx.node).utxos, people.miner.script).find(c => c.coin.height === 1)!;
  const outputs = [1000000n, 400000n, 300000n, 200000n, 600000n]
    .map(value => ({ value, scriptPubKey: people.alice.script }));
  const crowd = [1, 2, 3, 4, 5, 6].map(i => ({ value: 100000n,
    scriptPubKey: people[`crowd ${i}` as keyof typeof people].script }));
  return fundOutputs(coin, [...outputs, ...crowd], people.miner.script, people.miner.key);
}

function stuck(ctx: TimelockContext, id: string) {
  const a = payment(ctx, [timelockCoin(ctx, id, 0)], { rate: 5n });
  let next = recordPayment(ctx, 'Alice A', a.tx, a.fee);
  for (let i = 1; i <= 6; i++) {
    const from = ctx.plan.people[`crowd ${i}` as keyof typeof ctx.plan.people];
    const p = buildPayment([timelockCoin(ctx, id, i + 4)], { amount: 50000n, rate: 20n,
      payeeScript: ctx.plan.people.shop.script, changeScript: from.script });
    next = recordPayment(next, `crowd ${i}`, signPayment(p, from.key), p.fee);
  }
  const queue = timelockQueue(next);
  return { ctx: timelockMine(next, 3000), a: a.tx, queue };
}

function bump(ctx: TimelockContext, id: string, a: Transaction) {
  const c1 = timelockCoin(ctx, id, 0); const c2 = timelockCoin(ctx, id, 1);
  const same = payment(ctx, [c1], { amount: 100001n, fee: 705n });
  const small = payment(ctx, [c1], { fee: 805n });
  const larger = payment(ctx, [c1, c2], { fee: 950n });
  const tries = [timelockTry('Same fee, Bob gets one more sat', ctx.node, same.tx, same.fee),
    timelockTry('Add only 100 sats', ctx.node, small.tx, small.fee),
    timelockTry('Add c2, pay 950 sats', ctx.node, larger.tx, larger.fee)];
  const b = payment(ctx, [c1], { rate: 25n });
  const next = recordPayment(ctx, 'Alice B', b.tx, b.fee);
  tries.push(timelockTry('Resend Alice A', next.node, a, 705n));
  const old = ctx.payments.find(p => p.name === 'Alice A')!;
  const queue = Object.freeze([...timelockQueue(next),
    Object.freeze({ ...old, status: 'replaced' as const })]);
  return { ctx: next, tries, queue };
}

function absolute(ctx: TimelockContext, id: string, date: boolean) {
  const coin = timelockCoin(ctx, id, date ? 3 : 2);
  const locktime = date ? tip(ctx.node).block.header.timestamp : 107;
  const p = payment(ctx, [coin], { locktime, sequence: 0xfffffffe });
  const tries = [timelockTry('Before the lock', ctx.node, p.tx, p.fee),
    timelockTry('Miner tries the next block', ctx.node, p.tx, p.fee, ctx.plan.people.miner.script)];
  if (!date) {
    const ignored = payment(ctx, [coin], { locktime, sequence: 0xffffffff });
    tries.push(timelockTry('Final sequence ignores lock', ctx.node, ignored.tx, ignored.fee));
  }
  let next = ctx;
  while (tip(next.node).height < (date ? 113 : 106)) next = timelockMine(next);
  tries.push(timelockTry('At exact lock boundary', next.node, p.tx, p.fee));
  next = timelockMine(next);
  tries.push(timelockTry('Lock has passed', next.node, p.tx, p.fee));
  next = timelockMine(recordPayment(next, date ? 'date Q' : 'post-dated P', p.tx, p.fee));
  return { ctx: next, tries };
}

function vault(ctx: TimelockContext, id: string) {
  const { alice } = ctx.plan.people;
  const outputs = [0, 1].map(() => ({ value: 250000n, scriptPubKey: ctx.plan.script }));
  const f = fundOutputs(timelockCoin(ctx, id, 4), outputs, alice.script, alice.key);
  return { ctx: timelockMine(recordPayment(ctx, 'vault funding', f.tx, f.fee)), id: txid(f.tx) };
}

function backup(ctx: TimelockContext, id: string) {
  const spend = (options: Readonly<{ sequence: number; version?: number }>) =>
    buildTaprootSpend(timelockCoin(ctx, id, 0), ctx.plan.people.backup.script, 10n,
      ctx.plan.paths[0]!, options);
  const p = spend({ sequence: 6 });
  const tries = [timelockTry('Six-block sequence, too early', ctx.node, p.tx, p.fee),
    timelockTry('Miner tries block 117', ctx.node, p.tx, p.fee, ctx.plan.people.miner.script)];
  for (const [label, options] of [
    ['One-block sequence', { sequence: 1 }], ['Version 1', { sequence: 6, version: 1 }],
    ['Disable relative lock', { sequence: 0x80000006 }],
  ] as const) {
    const attempt = spend(options);
    tries.push(timelockTry(label, ctx.node, attempt.tx, attempt.fee));
  }
  let next = ctx;
  while (tip(next.node).height < 120) next = timelockMine(next);
  tries.push(timelockTry('Five confirmations', next.node, p.tx, p.fee));
  next = timelockMine(next);
  tries.push(timelockTry('Six confirmations', next.node, p.tx, p.fee));
  return { ctx: timelockMine(recordPayment(next, 'backup', p.tx, p.fee)), tries };
}

function heir(ctx: TimelockContext, id: string) {
  const spend = (locktime: number, sequence = 0xfffffffe) =>
    buildTaprootSpend(timelockCoin(ctx, id, 1), ctx.plan.people.heir.script, 10n,
      ctx.plan.paths[1]!, { locktime, sequence });
  const tries = [
    ['Lock height 122', 122, 0xfffffffe], ['Final sequence', 125, 0xffffffff],
    ['Date instead of height', 500000000, 0xfffffffe], ['Lock height 125, too early', 125, 0xfffffffe],
  ] as const;
  const checked = tries.map(([label, locktime, sequence]) => {
    const p = spend(locktime, sequence);
    return timelockTry(label, ctx.node, p.tx, p.fee);
  });
  let next = ctx;
  while (tip(next.node).height < 125) next = timelockMine(next);
  const p = spend(125);
  checked.push(timelockTry('After block 125', next.node, p.tx, p.fee));
  return { ctx: timelockMine(recordPayment(next, 'heir', p.tx, p.fee)), tries: checked };
}

function* spending(ctx: TimelockContext, id: string): Generator<TimelockStep> {
  const waiting = stuck(ctx, id);
  yield timelockStep(ctx, waiting.ctx, 'stuck', 'Higher fees fill the block; Alice waits.',
    [], waiting.queue);
  ctx = waiting.ctx;
  const bumped = bump(ctx, id, waiting.a);
  yield timelockStep(ctx, bumped.ctx, 'bump', 'Alice replaces her payment with a higher fee.',
    bumped.tries, bumped.queue);
  ctx = bumped.ctx;
  const next = timelockMine(timelockMine(ctx, 3000));
  yield timelockStep(ctx, next, 'confirmed', 'Alice confirms; the final crowd payment follows.');
  ctx = next;
  for (const date of [false, true]) {
    const locked = absolute(ctx, id, date);
    yield timelockStep(ctx, locked.ctx, date ? 'date-lock' : 'post-dated', date
      ? 'Date locks wait for the parent median time to pass.'
      : 'Lock 107 first permits block 108.', locked.tries);
    ctx = locked.ctx;
  }
  const funded = vault(ctx, id);
  yield timelockStep(ctx, funded.ctx, 'vault', 'One vault address hides Alice, backup and heir paths.');
  ctx = funded.ctx;
  const saved = backup(ctx, funded.id);
  yield timelockStep(ctx, saved.ctx, 'backup',
    'Six confirmations unlock the backup path for block 122.', saved.tries);
  ctx = saved.ctx;
  const inherited = heir(ctx, funded.id);
  yield timelockStep(ctx, inherited.ctx, 'heir',
    'After block 125, the heir can spend in block 126.', inherited.tries);
}

export function* timelockSteps(): Generator<TimelockStep> {
  const plan = timelockPlan();
  let ctx: TimelockContext = Object.freeze({ plan, node: createNode(SIM_PARAMS, makeGenesis(SIM_PARAMS)),
    payments: Object.freeze([]), blocks: Object.freeze([]) });
  const initial = ctx;
  for (let h = 1; h <= 100; h++) {
    const before = ctx; ctx = timelockMine(ctx);
    yield timelockStep(before, ctx, 'setup', 'The miner prepares coins for Alice and the crowd.',
      [], Object.freeze([]), false);
  }
  const funding = initialFunding(ctx);
  ctx = timelockMine(recordPayment(ctx, 'funding', funding.tx, funding.fee));
  yield timelockStep(initial, ctx, 'setup', 'Alice receives five coins; six crowd wallets receive one each.');
  yield* spending(ctx, txid(funding.tx));
}

export function runTimelocks(): readonly TimelockStep[] { return Object.freeze([...timelockSteps()]); }
