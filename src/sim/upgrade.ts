import { hexToBytes } from '../bytes.js';
import { serializeTransaction, txid } from '../transaction.js';
import type { Transaction } from '../transaction.js';
import { tip, upgradeNode } from './chain.js';
import type { NodeState } from './chain.js';
import { BIG_BLOCK_PARAMS } from './params.js';
import { selectCoins, signPayment } from './wallet.js';
import { upgradeCheats } from './upgrade-cheats.js';
import {
  upgradeContext, upgradeBroadcast, upgradeMine, upgradeStep, upgradePayment,
} from './upgrade-data.js';
import type { UpgradeContext, UpgradeStep } from './upgrade-data.js';
export type {
  UpgradeStep, UpgradeBlock, UpgradeNode, UpgradePayment, UpgradeEvent, UpgradeCheat, VotePeriod,
} from './upgrade-data.js';

const stages = Object.freeze([
  [15, 'defined', 'The voting window has not opened.'],
  [31, 'started', 'Voting opens: eight signals are not enough.'],
  [47, 'short', 'Eleven signals fall one short of the threshold.'],
  [63, 'locked', 'Twelve signals meet the threshold; lock-in starts next block.'],
  [79, 'grace', 'Locked in: one grace window before enforcement.'],
  [80, 'active', 'New rules activate; old nodes still follow the same chain.'],
  [100, 'mature', 'Miner one now has a mature coin to spend.'],
] as const);

function* setup(ctx: UpgradeContext): Generator<UpgradeStep, NodeState> {
  let early = ctx.nodes[0]!;
  for (let h = 1; h <= 100; h++) {
    const k = [8, 8, 11, 12, 12, 12, 12][Math.floor(h / 16)]!;
    const miner = h % 16 < k ? 'one' : 'two';
    const mined = upgradeMine(ctx, miner, String(h));
    upgradeBroadcast(ctx, mined.raw, 'block');
    if (h === 60) early = ctx.nodes[0]!;
    const [end, phase, summary] = stages.find(([end]) => h <= end)!;
    // One yield per block keeps the browser responsive. Only stage ends enter Back/Next history.
    yield upgradeStep(ctx, h === end ? phase : `mining-${h}`, summary,
      { phase, milestone: h === end, block: mined.view });
  }
  return early;
}

function pay(ctx: UpgradeContext) {
  const from = ctx.people.one;
  const payment = selectCoins(ctx.nodes[0]!, { script: from.script, changeScript: from.script,
    payeeScript: ctx.people.bob.script, amount: 1000000n, rate: 2n });
  const tx = signPayment(payment, from.key);
  ctx.paymentId = txid(tx);
  const raw = serializeTransaction(tx);
  upgradeBroadcast(ctx, raw, 'tx');
  const mined = upgradeMine(ctx, 'one', '101');
  upgradeBroadcast(ctx, mined.raw, 'block');
  const oldCopy = tip(ctx.nodes[2]!).block.transactions[1]!;
  return { raw, block: mined.raw, step: upgradeStep(ctx, 'pay',
    'Bob receives one million satoshis; old nodes see the same payment without witness.',
    { block: mined.view, payment: upgradePayment(payment, tx, oldCopy) }) };
}

function theftTransaction(ctx: UpgradeContext): Transaction {
  return { version: 2, locktime: 0,
    inputs: [{ prevTxid: hexToBytes(ctx.paymentId).reverse(), vout: 0,
      scriptSig: new Uint8Array(), sequence: 0xffffffff, witness: [] }],
    outputs: [{ value: 1000000n, scriptPubKey: ctx.people.two.script }] };
}

function* softFork(ctx: UpgradeContext, theft: Transaction): Generator<UpgradeStep> {
  // No mempool accepts this theft: insert it directly in the old miner's template.
  const stolen = upgradeMine(ctx, 'two', '102', { transactions: [theft] });
  upgradeBroadcast(ctx, stolen.raw, 'block');
  yield upgradeStep(ctx, 'theft', 'Old software accepts the theft; new software rejects it.',
    { block: stolen.view });
  const tie = upgradeMine(ctx, 'one', "102'");
  upgradeBroadcast(ctx, tie.raw, 'block');
  yield upgradeStep(ctx, 'heal-tie', 'Equal work leaves the old node on its first-seen theft block.',
    { phase: 'heal', block: tie.view });
  const win = upgradeMine(ctx, 'one', "103'");
  upgradeBroadcast(ctx, win.raw, 'block');
  yield upgradeStep(ctx, 'heal', 'More work reunites every node; Bob recovers his coin.',
    { block: win.view });
}

function* hardFork(ctx: UpgradeContext): Generator<UpgradeStep> {
  ctx.nodes[1] = upgradeNode(ctx.nodes[1]!, BIG_BLOCK_PARAMS);
  const script = new Uint8Array(1000001); script[0] = 0x6a;
  // The million-byte script's CompactSize uses five bytes; template overhead includes all five.
  const big = upgradeMine(ctx, 'big', '104', { extraOutputs: [{ value: 0n, scriptPubKey: script }] });
  upgradeBroadcast(ctx, big.raw, 'block');
  yield upgradeStep(ctx, 'hardfork', 'N2 switches rules; its large block is rejected by both other nodes.',
    { block: big.view });
  for (const [label, id] of [["104'", 'split-first'], ["105'", 'split-longer']] as const) {
    const small = upgradeMine(ctx, 'one', label);
    upgradeBroadcast(ctx, small.raw, 'block');
    yield upgradeStep(ctx, id, id === 'split-first'
      ? 'N2 rejects the original chain even though both branches have equal work.'
      : 'N2 rejects the original chain, even when it has more work.',
      { phase: 'split', block: small.view });
  }
  const next = upgradeMine(ctx, 'big', '105');
  upgradeBroadcast(ctx, next.raw, 'block');
  yield upgradeStep(ctx, 'split', 'Two incompatible chains remain; Bob owns a coin on each.',
    { block: next.view });
}

export function* upgradeSteps(): Generator<UpgradeStep> {
  const ctx = upgradeContext();
  yield upgradeStep(ctx, 'start', 'Two new nodes and one old node share genesis.');
  const early = yield* setup(ctx);
  const payment = pay(ctx);
  yield payment.step;
  const theft = theftTransaction(ctx);
  yield* softFork(ctx, theft);
  yield* hardFork(ctx);
  yield upgradeStep(ctx, 'cheats', 'Five rejected cheats explain where old and new rules differ.', {
    cheats: upgradeCheats(early, ctx.nodes[0]!, ctx.nodes[2]!, ctx.people.one.script,
      payment.raw, serializeTransaction(theft), payment.block),
  });
}

export function runUpgrade(): readonly UpgradeStep[] { return Object.freeze([...upgradeSteps()]); }
