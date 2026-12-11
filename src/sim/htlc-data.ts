import { addressToScriptPubKey, decodeAddress } from '../address.js';
import { serializeTransaction, txid } from '../transaction.js';
import type { Transaction } from '../transaction.js';
import { verifySpend } from '../verify-input.js';
import { acceptBlock, acceptTransaction, balance, tip } from './chain.js';
import type { NodeState } from './chain.js';
import type { HtlcPlan, HtlcContract } from './htlc-plan.js';
import { htlcTrace } from './htlc-trace.js';
import type { HtlcSample } from './htlc-trace.js';
import { buildBlockTemplate, mineBlock } from './miner.js';
import { timelockPayment } from './timelock-data.js';
import type { TimelockPayment } from './timelock-data.js';
import { outpointKey } from './utxo.js';

export type HtlcTry = Readonly<{
  label: string; height: number; code: string; reason: string; detail: string | null;
  payment: TimelockPayment; sample: HtlcSample;
}>;
export type HtlcBlock = Readonly<{ height: number; hash: string; txids: readonly string[];
  fees: string; label: string }>;
export type HtlcContext = Readonly<{
  plan: HtlcPlan; node: NodeState; payments: readonly TimelockPayment[]; blocks: readonly HtlcBlock[];
}>;
export type HtlcStep = Readonly<{
  phase: string; summary: string; milestone: boolean; beforeHeight: number; height: number; tipHash: string;
  people: Readonly<Record<string, string>>; htlcs: HtlcPlan['htlcs'];
  balances: Readonly<Record<string, string>>;
  payments: readonly TimelockPayment[]; blocks: readonly HtlcBlock[]; tries: readonly HtlcTry[];
  samples: readonly HtlcSample[];
}>;
export function htlcCoin(ctx: HtlcContext, id: string, vout: number) {
  const outpoint = `${id}:${vout}`;
  const coin = tip(ctx.node).utxos.get(outpoint);
  if (!coin) throw new Error('HTLC story coin is missing');
  return Object.freeze({ outpoint, coin });
}
export function htlcRecord(ctx: HtlcContext, name: string, tx: Transaction, fee: bigint): HtlcContext {
  const response = acceptTransaction(ctx.node, serializeTransaction(tx));
  if (!response.result.ok) throw new Error(`${response.result.code}: ${response.result.reason}`);
  return Object.freeze({ ...ctx, node: response.node,
    payments: Object.freeze([...ctx.payments, timelockPayment(name, tx, fee)]) });
}
export function htlcMine(ctx: HtlcContext, label: string): HtlcContext {
  const template = buildBlockTemplate(ctx.node, { payoutScript: ctx.plan.people.miner.script });
  const response = acceptBlock(ctx.node, mineBlock(template));
  if (!response.result.ok) throw new Error(response.result.reason);
  const head = tip(response.node);
  const block = Object.freeze({ height: head.height, hash: head.hash,
    txids: Object.freeze(head.block.transactions.slice(1).map(txid)), fees: String(template.fees), label });
  return Object.freeze({ ...ctx, node: response.node, blocks: Object.freeze([...ctx.blocks, block]) });
}
export function htlcStep(
  before: HtlcContext, ctx: HtlcContext, phase: string, summary: string,
  tries: readonly HtlcTry[] = [], samples: readonly HtlcSample[] = [], milestone = true,
): HtlcStep {
  const people = Object.freeze(Object.fromEntries(Object.entries(ctx.plan.people).map(([n, p]) =>
    [n, p.address])));
  const balances = Object.freeze(Object.fromEntries(['alice', 'bob', 'carol', 'mallory'].map(n =>
    [n, String(balance(ctx.node, addressToScriptPubKey(decodeAddress(people[n]!, 'regtest'))))])));
  return Object.freeze({ phase, summary, milestone, beforeHeight: tip(before.node).height,
    height: tip(ctx.node).height, tipHash: ctx.node.tipHash, people, balances, htlcs: ctx.plan.htlcs,
    payments: Object.freeze(ctx.payments.slice(before.payments.length)),
    blocks: Object.freeze(ctx.blocks.slice(before.blocks.length)), tries: Object.freeze([...tries]),
    samples: Object.freeze([...samples, ...tries.map(t => t.sample)]) });
}
/** Probe disposable snapshots; relay failures are rechecked under block flags by verifySpend. */
export function htlcTry(label: string, ctx: HtlcContext, tx: Transaction, contract: HtlcContract,
  fee = 1500n, block = false): HtlcTry {
  const node = ctx.node;
  const response = block ? acceptBlock(node, mineBlock({ ...buildBlockTemplate(node,
    { payoutScript: ctx.plan.people.miner.script }), transactions: [tx], fees: fee }))
    : acceptTransaction(node, serializeTransaction(tx));
  const result = response.result;
  let detail: string | null = null;
  if (!result.ok && ['script-verify-failed', 'non-mandatory-script-verify-flag'].includes(result.code)) {
    const prevouts = tx.inputs.map(i => tip(node).utxos.get(outpointKey(i))!);
    const checked = verifySpend(tx, 0, prevouts[0]!, { prevouts, policy: !block });
    if (!checked.ok) detail = checked.reason;
  }
  return Object.freeze({ label, height: tip(node).height, code: result.ok ? 'accepted' : result.code,
    reason: result.ok ? 'Accepted on a disposable snapshot.' : result.reason, detail,
    payment: timelockPayment(label, tx, fee), sample: htlcTrace(label, tx, contract, !block) });
}
