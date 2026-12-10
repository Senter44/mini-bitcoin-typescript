import { txid } from '../transaction.js';
import { tip } from './chain.js';
import { journeyCheats } from './journey-cheats.js';
import {
  journeyContext, journeyStep, journeyMine, broadcast, preparePayment, paymentView,
} from './journey-data.js';
import type { JourneyContext, JourneyStep, PaymentView } from './journey-data.js';
export type { JourneyStep, PaymentView, MiningView, NodeView, CheatView } from './journey-data.js';

function* setup(ctx: JourneyContext): Generator<JourneyStep> {
  yield journeyStep(ctx, 'genesis', 'Network', 'Three nodes start with the same genesis block.');
  for (let height = 1; height <= 110; height++) {
    const mined = journeyMine(ctx, 'one', String(height));
    broadcast(ctx, mined.raw, 'block');
    // Yield each block for browser responsiveness; every tenth block explicitly reports setup progress.
    yield journeyStep(ctx, height === 110 ? 'setup' : `setup-${height}`, 'Miner one',
      height % 10 === 0 ? 'Setup progress: coins are becoming mature.' : 'Mining the next setup block.',
      { values: { progress: `${height}/110`, milestone: String(height % 10 === 0) }, blocks: [mined.view] });
  }
}

function* fund(ctx: JourneyContext): Generator<JourneyStep> {
  const prepared = preparePayment(ctx, ctx.people.one, ctx.people.alice, 1000000n, 2n);
  broadcast(ctx, prepared.raw, 'tx');
  const mined = journeyMine(ctx, 'one', '111');
  broadcast(ctx, mined.raw, 'block');
  yield journeyStep(ctx, 'fund', 'Miner one', 'Alice receives one coin worth one million satoshis.',
    { payments: [paymentView('fund', prepared.payment, prepared.tx)], blocks: [mined.view] });
}

function* busyAndMine(ctx: JourneyContext, alice: PaymentView): Generator<JourneyStep> {
  const busy: PaymentView[] = [];
  for (const rate of [30n, 22n, 15n, 3n, 1n]) {
    const p = preparePayment(ctx, ctx.people.one, ctx.people.someone, 100000n, rate);
    broadcast(ctx, p.raw, 'tx');
    busy.push(paymentView(`busy-${rate}`, p.payment, p.tx));
  }
  yield journeyStep(ctx, 'busy', 'Miner one', 'Five payments compete with Alice.', { payments: busy });
  const mined = journeyMine(ctx, 'two', '112', 4000);
  const included = new Set(mined.template.transactions.map(txid));
  const views = new Map([...busy, alice].map(p => [p.txid, p]));
  const waiting = [...busy, alice].filter(p => !included.has(p.txid));
  yield journeyStep(ctx, 'miner', 'Miner two', 'Highest fee rates fit first; one payment waits.', {
    blocks: [mined.view], values: { coinbase: String(mined.block.transactions[0]!.outputs[0]!.value),
      waiting: waiting.map(p => p.name).join(', '), fees: String(mined.template.fees) },
    payments: mined.template.transactions.map(tx => views.get(txid(tx))!),
  });
  broadcast(ctx, mined.raw, 'block');
  yield journeyStep(ctx, 'check', 'N1, N2, N3', 'Each node checks the block; Bob has one confirmation.');
  const blocks = [];
  for (const height of [113, 114]) {
    const next = journeyMine(ctx, 'one', String(height));
    broadcast(ctx, next.raw, 'block');
    blocks.push(next.view);
  }
  yield journeyStep(ctx, 'wait', 'Miner one', 'Two more blocks give Bob three confirmations.', { blocks });
}

function* race(ctx: JourneyContext): Generator<JourneyStep> {
  const x = preparePayment(ctx, ctx.people.someone, ctx.people.someone, 50000n, 5n);
  broadcast(ctx, x.raw, 'tx', [1, 2]);
  const a = journeyMine(ctx, 'one', '115a');
  const b = journeyMine(ctx, 'two', '115b');
  broadcast(ctx, a.raw, 'block', [0]);
  broadcast(ctx, b.raw, 'block', [1, 2]);
  broadcast(ctx, b.raw, 'block', [0]);
  broadcast(ctx, a.raw, 'block', [1, 2]);
  yield journeyStep(ctx, 'race', 'Two miners', 'Equal work splits the tips; first seen wins.', {
    blocks: [a.view, b.view], payments: [paymentView('X', x.payment, x.tx)],
    values: { deliveredTo: 'X reached N2 and N3 only' },
  });
  const win = journeyMine(ctx, 'one', '116');
  broadcast(ctx, win.raw, 'block');
  yield journeyStep(ctx, 'settle', 'Miner one', 'More work reunites nodes; X returns to two mempools.',
    { blocks: [win.view] });
}

export function* journeySteps(): Generator<JourneyStep> {
  const ctx = journeyContext();
  yield* setup(ctx);
  yield* fund(ctx);
  yield journeyStep(ctx, 'bob', 'Bob', 'Bob shares his regtest address.',
    { values: { address: ctx.people.bob.address } });
  const payment = preparePayment(ctx, ctx.people.alice, ctx.people.bob, 300000n, 7n);
  ctx.aliceTxid = txid(payment.tx);
  const view = paymentView('Alice', payment.payment, payment.tx);
  yield journeyStep(ctx, 'alice', 'Alice', 'Alice signs and keeps the change.', { payments: [view] });
  broadcast(ctx, payment.raw, 'tx');
  yield journeyStep(ctx, 'nodes', 'N1, N2, N3', 'All three nodes accept Alice into their mempools.');
  yield* busyAndMine(ctx, view);
  yield* race(ctx);
  yield journeyStep(ctx, 'cheats', 'N1', 'Seven cheats fail; the node remains unchanged.', {
    cheats: journeyCheats(ctx, payment.payment.coins[0]!),
    values: { finalHeight: String(tip(ctx.nodes[0]!).height) },
  });
}

export function runJourney(): readonly JourneyStep[] { return Object.freeze([...journeySteps()]); }
