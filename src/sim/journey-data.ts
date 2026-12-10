import { decodeAddress, addressToScriptPubKey, p2wpkhAddress } from '../address.js';
import { blockWeight, parseBlock } from '../block.js';
import { encodePoint, keyFromWords, publicKeyFromPrivate } from '../keys.js';
import { serializeTransaction, txid, vsize } from '../transaction.js';
import type { Transaction } from '../transaction.js';
import {
  acceptBlock, acceptTransaction, activeChain, balance, confirmations, createNode, tip,
} from './chain.js';
import type { NodeState, BlockResult } from './chain.js';
import { makeGenesis } from './genesis.js';
import { buildBlockTemplate, mineBlockWithStats } from './miner.js';
import { SIM_PARAMS } from './params.js';
import type { Check } from './result.js';
import { selectCoins, signPayment } from './wallet.js';
import type { Payment } from './wallet.js';

export type Person = Readonly<{ key: bigint; address: string; script: Uint8Array }>;
export type PaymentView = Readonly<{
  name: string; txid: string; fee: string; change: string; vsize: number; estimatedVsize: number;
  coinHeights: readonly number[];
}>;
export type MiningView = Readonly<{
  label: string; height: number; hash: string; nonce: number;
  tries: number; extraNonce: number; weight: number;
}>;
export type CheatView = Readonly<{
  name: string; ok: boolean; code: string; reason: string; unchanged: boolean;
}>;
export type NodeView = Readonly<{
  name: string; height: number; hash: string; ok: boolean; mempool: number;
  blocks: readonly Readonly<{ height: number; hash: string }>[];
  dropped: readonly string[]; added: readonly string[]; returned: readonly string[];
}>;
export type JourneyStep = Readonly<{
  id: string; actor: string; summary: string; values: Readonly<Record<string, string>>;
  payments: readonly PaymentView[]; blocks: readonly MiningView[]; nodes: readonly NodeView[];
  confirmations: number; balances: Readonly<{ alice: string; bob: string }>; cheats: readonly CheatView[];
}>;

export type JourneyContext = {
  nodes: NodeState[]; results: (Check | BlockResult)[]; aliceTxid: string;
  people: Readonly<Record<'alice' | 'bob' | 'one' | 'two' | 'someone', Person>>;
};

function person(words: string): Person {
  const key = keyFromWords(words);
  const address = p2wpkhAddress(encodePoint(publicKeyFromPrivate(key)), 'regtest');
  return { key, address, script: addressToScriptPubKey(decodeAddress(address, 'regtest')) };
}

export function journeyContext(): JourneyContext {
  const genesis = makeGenesis(SIM_PARAMS);
  return { nodes: [0, 1, 2].map(() => createNode(SIM_PARAMS, genesis)), results: [], aliceTxid: '', people: {
    alice: person('alice'), bob: person('bob'), one: person('miner one'),
    two: person('miner two'), someone: person('someone'),
  } };
}

function nodeView(node: NodeState, i: number, result: Check | BlockResult | undefined): NodeView {
  const reorg = result?.ok && 'dropped' in result ? result : null;
  return Object.freeze({ name: `N${i + 1}`, height: tip(node).height, hash: node.tipHash,
    ok: result?.ok ?? true, mempool: node.mempool.size,
    blocks: Object.freeze(activeChain(node).slice(-6)
      .map(b => Object.freeze({ height: b.height, hash: b.hash }))),
    dropped: reorg?.dropped ?? [], added: reorg?.added ?? [], returned: reorg?.returned ?? [] });
}

export function journeyStep(
  ctx: JourneyContext, id: string, actor: string, summary: string,
  details: Partial<Pick<JourneyStep, 'values' | 'payments' | 'blocks' | 'cheats'>> = {},
): JourneyStep {
  const node = ctx.nodes[0]!;
  const step = Object.freeze({ id, actor, summary,
    values: Object.freeze({ ...details.values }), payments: Object.freeze([...(details.payments ?? [])]),
    blocks: Object.freeze([...(details.blocks ?? [])]), cheats: Object.freeze([...(details.cheats ?? [])]),
    nodes: Object.freeze(ctx.nodes.map((n, i) => nodeView(n, i, ctx.results[i]))),
    confirmations: confirmations(node, ctx.aliceTxid), balances: Object.freeze({
      alice: String(balance(node, ctx.people.alice.script)),
      bob: String(balance(node, ctx.people.bob.script)),
    }) });
  // A step reports only the broadcasts since the previous step, so a reorg is shown once.
  ctx.results = [];
  return step;
}

export function broadcast(
  ctx: JourneyContext, raw: Uint8Array, kind: 'block' | 'tx', indices = [0, 1, 2],
): void {
  for (const i of indices) {
    // Raw bytes cross every node boundary; each recipient performs its own parse and script checks.
    const accepted = kind === 'block'
      ? acceptBlock(ctx.nodes[i]!, raw) : acceptTransaction(ctx.nodes[i]!, raw);
    ctx.nodes[i] = accepted.node;
    ctx.results[i] = accepted.result;
    if (!accepted.result.ok) throw new Error(`${accepted.result.code}: ${accepted.result.reason}`);
  }
}

export function preparePayment(ctx: JourneyContext, from: Person, to: Person, amount: bigint, rate: bigint) {
  const payment = selectCoins(ctx.nodes[0]!, { script: from.script, changeScript: from.script,
    payeeScript: to.script, amount, rate });
  const tx = signPayment(payment, from.key);
  return { payment, tx, raw: serializeTransaction(tx) };
}

export function paymentView(name: string, payment: Payment, tx: Transaction): PaymentView {
  return Object.freeze({ name, txid: txid(tx), fee: String(payment.fee), change: String(payment.change),
    vsize: vsize(tx), estimatedVsize: payment.estimatedVsize,
    coinHeights: Object.freeze(payment.coins.map(c => c.coin.height)) });
}

export function journeyMine(ctx: JourneyContext, miner: 'one' | 'two', label: string, maxWeight?: number) {
  const node = ctx.nodes[miner === 'one' ? 0 : 2]!;
  const template = buildBlockTemplate(node, { payoutScript: ctx.people[miner].script,
    ...(maxWeight === undefined ? {} : { maxWeight }) });
  const mined = mineBlockWithStats(template);
  const block = parseBlock(mined.raw);
  const view: MiningView = Object.freeze({ label, height: template.height, hash: mined.hash,
    nonce: mined.nonce, tries: mined.tries, extraNonce: mined.extraNonce, weight: blockWeight(block) });
  return { ...mined, template, block, view };
}
