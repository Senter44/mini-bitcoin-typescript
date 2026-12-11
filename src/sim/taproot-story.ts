import { hexToBytes } from '../bytes.js';
import { serializeTransaction, serializeWithoutWitness, txid, vsize, weight } from '../transaction.js';
import type { Transaction } from '../transaction.js';
import { acceptBlock, acceptTransaction, createNode, tip } from './chain.js';
import type { NodeState } from './chain.js';
import { makeGenesis } from './genesis.js';
import { buildBlockTemplate, mineBlock } from './miner.js';
import { SIM_PARAMS } from './params.js';
import { taprootChecks } from './taproot-checks.js';
import { TAPROOT_REVEALS, taprootPaths, taprootPayment, taprootPlan, taprootStep } from './taproot-data.js';
import type { TaprootContext, TaprootPlan, TaprootStep } from './taproot-data.js';
import { buildTaprootSpend } from './taproot-wallet.js';
import { coinsFor } from './utxo.js';
import type { Spendable } from './utxo.js';
import { signP2wpkhInput } from './wallet.js';
export type { TaprootStep, TaprootSpend, TaprootComparison, TaprootFunding, TaprootReveal }
  from './taproot-data.js';
export type { TaprootCheck } from './taproot-checks.js';

function mine(node: NodeState, payoutScript: Uint8Array, tx?: Transaction): NodeState {
  let pending = node;
  if (tx) {
    const response = acceptTransaction(node, serializeTransaction(tx));
    if (!response.result.ok) throw new Error(response.result.reason);
    pending = response.node;
  }
  const accepted = acceptBlock(pending, mineBlock(buildBlockTemplate(pending, { payoutScript })));
  if (!accepted.result.ok) throw new Error(accepted.result.reason);
  return accepted.node;
}

function draft(coin: Spendable, outputs: Transaction['outputs']): Transaction {
  const [id, index] = coin.outpoint.split(':');
  return { version: 2, locktime: 0, outputs,
    inputs: [{ prevTxid: hexToBytes(id!).reverse(), vout: Number(index), scriptSig: new Uint8Array(),
      sequence: 0xffffffff, witness: [new Uint8Array(72), new Uint8Array(33)] }] };
}

function funding(node: NodeState, plan: TaprootPlan) {
  const coin = coinsFor(tip(node).utxos, plan.people.miner.script).find(c => c.coin.height === 1)!;
  const outputs = Array.from({ length: 3 }, () => ({ value: 100000000n, scriptPubKey: plan.script }));
  const change = { value: coin.coin.value - 300000000n, scriptPubKey: plan.people.miner.script };
  const placeholder = draft(coin, [...outputs, change]);
  const fee = 10n * BigInt(vsize(placeholder));
  const payable = { ...placeholder, outputs: [...outputs, { ...change, value: change.value - fee }] };
  const tx = signP2wpkhInput(payable,
    0, coin.coin, plan.people.miner.key);
  const next = mine(node, plan.people.miner.script, tx);
  return { tx, node: next, view: Object.freeze({ ...taprootPayment(tx, fee, next),
    change: String(tx.outputs[3]!.value) }) };
}

function comparison(ctx: TaprootContext) {
  const { bob, miner } = ctx.plan.people;
  const coin = coinsFor(tip(ctx.node).utxos, bob.script).find(c => c.coin.height === 102)!;
  // Bob signs a payment to the miner for comparison only; it is never submitted or mined.
  const placeholder = draft(coin, [{ value: coin.coin.value, scriptPubKey: miner.script }]);
  const tx = signP2wpkhInput({ ...placeholder,
    outputs: [{ ...placeholder.outputs[0]!, value: coin.coin.value - 10n * BigInt(vsize(placeholder)) }] },
  0, coin.coin, bob.key);
  return Object.freeze({ txid: txid(tx), vsize: vsize(tx), weight: weight(tx),
    witnessBytes: serializeTransaction(tx).length - serializeWithoutWitness(tx).length - 2,
    signatureLength: tx.inputs[0]!.witness[0]!.length });
}

function* spendSteps(
  ctx: TaprootContext, fundedTx: Transaction,
): Generator<TaprootStep, TaprootContext> {
  const coins = [0, 1, 2].map(vout => ({ outpoint: `${txid(fundedTx)}:${vout}`,
    coin: tip(ctx.node).utxos.get(`${txid(fundedTx)}:${vout}`)! }));
  const payments = taprootPaths(ctx.plan).map((path, i) =>
    buildTaprootSpend(coins[i]!, ctx.plan.people.bob.script, 10n, path));
  const checks = taprootChecks(ctx.node, ctx.plan, coins, payments.map(p => p.tx));
  const stages = [
    ['key-path', 'Alice signs once; the entire backup tree stays hidden.'],
    ['backup-leaf', 'The backup key reveals its leaf and only the other leaf hash.'],
    ['two-keys-leaf', 'Carol and Dave sign together; the backup script stays hidden.'],
  ] as const;
  let next = ctx;
  for (const [i, payment] of payments.entries()) {
    const node = mine(next.node, next.plan.people.miner.script, payment.tx);
    const [name, summary] = stages[i]!;
    const spend = Object.freeze({ ...taprootPayment(payment.tx, payment.fee, node),
      name, reveal: TAPROOT_REVEALS[i]! });
    next = Object.freeze({ ...next, node, spends: Object.freeze([...next.spends, spend]) });
    yield taprootStep(next, name, summary);
  }
  return Object.freeze({ ...next, checks });
}

export function* taprootSteps(): Generator<TaprootStep> {
  const plan = taprootPlan();
  let ctx: TaprootContext = Object.freeze({ plan, node: createNode(SIM_PARAMS, makeGenesis(SIM_PARAMS)),
    funding: null, spends: Object.freeze([]), comparison: null, checks: Object.freeze([]) });
  yield taprootStep(ctx, 'keys', 'Alice, backup, Carol, Dave, Bob and the miner make deterministic keys.');
  yield taprootStep(ctx, 'tree', 'Two backup leaves form a sorted Merkle commitment.');
  yield taprootStep(ctx, 'address', 'Alice adds the tree tweak; one address hides three spending paths.');
  for (let height = 1; height <= 100; height++) {
    ctx = Object.freeze({ ...ctx, node: mine(ctx.node, plan.people.miner.script) });
    // One yield per setup block lets the UI return to animation frames without noisy announcements.
    yield taprootStep(ctx, 'setup', 'The miner prepares a mature coin for Alice.', height === 100);
  }
  const funded = funding(ctx.node, plan);
  ctx = Object.freeze({ ...ctx, node: funded.node, funding: funded.view });
  yield taprootStep(ctx, 'funded', 'The miner pays Alice three coins through one Taproot address.');
  ctx = yield* spendSteps(ctx, funded.tx);
  ctx = Object.freeze({ ...ctx, comparison: comparison(ctx) });
  yield taprootStep(ctx, 'sizes', 'Key path saves bytes; backup leaves cost more only when used.');
  yield taprootStep(ctx, 'checks', 'Seven cheats fail against the unchanged node snapshot after funding.');
}

export function runTaproot(): readonly TaprootStep[] { return Object.freeze([...taprootSteps()]); }
