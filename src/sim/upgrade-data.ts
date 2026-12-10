import { addressToScriptPubKey, decodeAddress, p2pkhAddress, p2wpkhAddress } from '../address.js';
import { blockWeight, parseBlock } from '../block.js';
import { encodePoint, keyFromWords, publicKeyFromPrivate } from '../keys.js';
import { serializeTransaction, serializeWithoutWitness, txid, wtxid } from '../transaction.js';
import type { Transaction, TxOutput } from '../transaction.js';
import {
  acceptBlock, acceptTransaction, activeChain, balance, confirmations, createNode, tip,
} from './chain.js';
import type { NodeState, BlockResult } from './chain.js';
import { strippedSize } from './block-rules.js';
import { makeGenesis } from './genesis.js';
import { buildBlockTemplate, mineBlockWithStats } from './miner.js';
import { LEGACY_PARAMS, UPGRADE_PARAMS } from './params.js';
import { relayBytes } from './relay.js';
import type { Check } from './result.js';
import { signals } from './versionbits.js';
import type { DeploymentState } from './versionbits.js';
import type { Person } from './journey-data.js';
import type { Payment } from './wallet.js';

export type UpgradeBlock = Readonly<{
  label: string; hash: string; height: number; nonce: number; tries: number;
  bytes: number; strippedBytes: number; weight: number; miner: string;
}>;
export type UpgradeEvent = Readonly<{
  node: string; kind: 'block' | 'tx'; ok: boolean; code: string;
}>;
export type UpgradeNode = Readonly<{
  name: string; ruleset: 'segwit' | 'legacy'; state: DeploymentState | null;
  height: number; hash: string; ok: boolean; code: string; bob: string; confirmations: number;
  mempool: number; dropped: number; added: number; returned: number;
  blocks: readonly Readonly<{ height: number; hash: string }>[];
}>;
export type VoteCell = Readonly<{ height: number; miner: string; signals: boolean }>;
export type VotePeriod = Readonly<{
  period: number; count: number; state: DeploymentState | null; cells: readonly VoteCell[];
}>;
export type UpgradePayment = Readonly<{
  txid: string; wtxid: string; legacyTxid: string; legacyWtxid: string;
  bytes: number; strippedBytes: number; fee: string; change: string;
}>;
export type UpgradeCheat = Readonly<{ name: string; target: string; code: string; unchanged: boolean }>;
export type UpgradeStep = Readonly<{
  id: string; phase: string; milestone: boolean; summary: string; nodes: readonly UpgradeNode[];
  periods: readonly VotePeriod[]; events: readonly UpgradeEvent[]; cheats: readonly UpgradeCheat[];
  block?: UpgradeBlock; payment?: UpgradePayment;
}>;
export type UpgradeContext = {
  nodes: NodeState[]; results: (Check | BlockResult)[]; events: UpgradeEvent[]; paymentId: string;
  miners: Map<string, string>; people: Readonly<Record<'one' | 'two' | 'big' | 'bob', Person>>;
};

function person(words: string, legacy = false): Person {
  const key = keyFromWords(words);
  const publicKey = encodePoint(publicKeyFromPrivate(key));
  const address = (legacy ? p2pkhAddress : p2wpkhAddress)(publicKey, 'regtest');
  const script = addressToScriptPubKey(decodeAddress(address, 'regtest'));
  return Object.freeze({ key, address, get script() { return script.slice(); } });
}

export function upgradeContext(): UpgradeContext {
  const genesis = makeGenesis(UPGRADE_PARAMS);
  return { nodes: [UPGRADE_PARAMS, UPGRADE_PARAMS, LEGACY_PARAMS].map(p => createNode(p, genesis)),
    results: [], events: [], paymentId: '', miners: new Map(), people: Object.freeze({
      one: person('miner one'), two: person('miner two', true), big: person('miner big'), bob: person('bob'),
    }) };
}

export function upgradeBroadcast(ctx: UpgradeContext, raw: Uint8Array, kind: 'block' | 'tx'): void {
  ctx.nodes.forEach((node, i) => {
    const bytes = relayBytes(node, kind, raw);
    const response = kind === 'block' ? acceptBlock(node, bytes) : acceptTransaction(node, bytes);
    ctx.nodes[i] = response.node;
    ctx.results[i] = response.result;
    ctx.events.push(Object.freeze({ node: `N${i + 1}`, kind, ok: response.result.ok,
      code: response.result.ok ? 'accepted' : response.result.code }));
  });
}

function nodeView(ctx: UpgradeContext, node: NodeState, i: number): UpgradeNode {
  const result = ctx.results[i];
  const reorg = result?.ok && 'dropped' in result ? result : null;
  return Object.freeze({ name: `N${i + 1}`, ruleset: node.params.ruleset, state: tip(node).segwit,
    height: tip(node).height, hash: node.tipHash, ok: result?.ok ?? true,
    code: result && !result.ok ? result.code : 'accepted', bob: String(balance(node, ctx.people.bob.script)),
    confirmations: confirmations(node, ctx.paymentId), mempool: node.mempool.size,
    dropped: reorg?.dropped.length ?? 0, added: reorg?.added.length ?? 0,
    returned: reorg?.returned.length ?? 0,
    blocks: Object.freeze(activeChain(node).slice(-6)
      .map(b => Object.freeze({ height: b.height, hash: b.hash }))),
  });
}

function periods(ctx: UpgradeContext): readonly VotePeriod[] {
  const chain = activeChain(ctx.nodes[0]!);
  return Object.freeze(Array.from({ length: 7 }, (_, period) => {
    const blocks = chain.filter(b => Math.floor(b.height / 16) === period);
    const cells = blocks.map(b => Object.freeze({ height: b.height,
      miner: b.height === 0 ? 'genesis' : ctx.miners.get(b.hash)!,
      signals: signals(b.block.header.version, 1) }));
    return Object.freeze({ period, state: blocks[0]?.segwit ?? null,
      count: cells.filter(c => c.signals).length, cells: Object.freeze(cells) });
  }));
}

export function upgradeStep(
  ctx: UpgradeContext, id: string, summary: string,
  details: Partial<Pick<UpgradeStep, 'phase' | 'milestone' | 'block' | 'payment' | 'cheats'>> = {},
): UpgradeStep {
  const step = Object.freeze({ id, phase: details.phase ?? id,
    milestone: details.milestone ?? true, summary,
    ...details, nodes: Object.freeze(ctx.nodes.map((node, i) => nodeView(ctx, node, i))),
    periods: periods(ctx),
    events: Object.freeze([...ctx.events]), cheats: Object.freeze([...(details.cheats ?? [])]) });
  ctx.results = []; ctx.events = [];
  return step;
}

export function upgradeMine(
  ctx: UpgradeContext, miner: 'one' | 'two' | 'big', label: string,
  options: Readonly<{ transactions?: readonly Transaction[]; extraOutputs?: readonly TxOutput[] }> = {},
) {
  const node = ctx.nodes[miner === 'one' ? 0 : miner === 'two' ? 2 : 1]!;
  const base = buildBlockTemplate(node, { payoutScript: ctx.people[miner].script,
    extraOutputs: options.extraOutputs ?? [] });
  const template = options.transactions ? { ...base, transactions: options.transactions } : base;
  const mined = mineBlockWithStats(template);
  const block = parseBlock(mined.raw);
  ctx.miners.set(mined.hash, miner);
  const view: UpgradeBlock = Object.freeze({ label, hash: mined.hash, height: template.height,
    nonce: mined.nonce, tries: mined.tries, bytes: mined.raw.length, strippedBytes: strippedSize(block),
    weight: blockWeight(block), miner });
  return { raw: mined.raw, view };
}

export function upgradePayment(payment: Payment, tx: Transaction, oldCopy: Transaction): UpgradePayment {
  return Object.freeze({ txid: txid(tx), wtxid: wtxid(tx), legacyTxid: txid(oldCopy),
    // Measure the transaction actually stored by the old node, after wire stripping and validation.
    legacyWtxid: wtxid(oldCopy), bytes: serializeTransaction(tx).length,
    strippedBytes: serializeWithoutWitness(oldCopy).length,
    fee: String(payment.fee), change: String(payment.change) });
}
