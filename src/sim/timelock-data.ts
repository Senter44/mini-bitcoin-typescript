import { addressToScriptPubKey, decodeAddress, p2trAddress, p2wpkhAddress } from '../address.js';
import { blockWeight } from '../block.js';
import { hexToBytes } from '../bytes.js';
import { encodePoint, keyFromWords, publicKeyFromPrivate } from '../keys.js';
import { xOnly } from '../schnorr.js';
import { controlBlock, taprootTree, taprootTweak } from '../taproot.js';
import { serializeTransaction, txid, vsize, weight } from '../transaction.js';
import type { Transaction } from '../transaction.js';
import { acceptBlock, acceptTransaction, tip } from './chain.js';
import type { NodeState } from './chain.js';
import { parentMtp } from './clock.js';
import { buildBlockTemplate, mineBlock, selectByFeeRate } from './miner.js';
import { tapscriptTimelock } from './taproot-wallet.js';
import type { TaprootPath } from './taproot-wallet.js';
import type { TimelockTry } from './timelock-tries.js';
import type { Spendable } from './utxo.js';
import { signP2wpkhInput } from './wallet.js';

const names = ['alice', 'bob', 'shop', 'backup', 'heir', 'miner',
  'crowd 1', 'crowd 2', 'crowd 3', 'crowd 4', 'crowd 5', 'crowd 6'] as const;
type Name = typeof names[number];
function person(name: Name) {
  const key = keyFromWords(`timelock ${name}`);
  const address = p2wpkhAddress(encodePoint(publicKeyFromPrivate(key)), 'regtest');
  const script = addressToScriptPubKey(decodeAddress(address, 'regtest'));
  return Object.freeze({ key, address, get script() { return script.slice(); } });
}

export function timelockPlan() {
  const people = Object.freeze(Object.fromEntries(names.map(n => [n, person(n)])) as
    Readonly<Record<Name, ReturnType<typeof person>>>);
  const pub = (name: Name) => xOnly(publicKeyFromPrivate(people[name].key));
  const tree = taprootTree([{ script: tapscriptTimelock('after-blocks', 6n, pub('backup')) },
    { script: tapscriptTimelock('after-height', 125n, pub('heir')) }]);
  const internal = pub('alice');
  const address = p2trAddress(taprootTweak(internal, tree.root).outputKey, 'regtest');
  const script = addressToScriptPubKey(decodeAddress(address, 'regtest'));
  const paths: readonly TaprootPath[] = Object.freeze(tree.leaves.map((l, i) => {
    const control = controlBlock(internal, l.leaf, l.path);
    return Object.freeze({ kind: 'script' as const, leaf: l.leaf,
      get control() { return control.slice(); },
      keys: Object.freeze([people[i === 0 ? 'backup' : 'heir'].key]) });
  }));
  return Object.freeze({ people, tree, paths, address, get script() { return script.slice(); } });
}
export type TimelockPlan = ReturnType<typeof timelockPlan>;
export type TimelockPayment = Readonly<{
  name: string; txid: string; vsize: number; weight: number; fee: string; rate: string;
  outputs: readonly string[]; witness: readonly number[];
}>;
export type TimelockBlock = Readonly<{
  height: number; hash: string; weight: number; txids: readonly string[]; contents: readonly string[];
}>;
export type TimelockQueue = TimelockPayment & Readonly<{ status: 'pending' | 'replaced' }>;
export type TimelockContext = Readonly<{
  plan: TimelockPlan; node: NodeState; payments: readonly TimelockPayment[]; blocks: readonly TimelockBlock[];
}>;
export type TimelockStep = Readonly<{
  id: string; phase: string; milestone: boolean; summary: string; beforeHeight: number; height: number;
  mtp: number; mempool: readonly string[]; queue: readonly TimelockQueue[];
  payments: readonly TimelockPayment[]; blocks: readonly TimelockBlock[]; tries: readonly TimelockTry[];
  vault: Readonly<{ address: string; leafBytes: readonly number[] }>;
}>;

export function timelockPayment(name: string, tx: Transaction, fee: bigint): TimelockPayment {
  return Object.freeze({ name, txid: txid(tx), vsize: vsize(tx), weight: weight(tx), fee: String(fee),
    rate: (Number(fee) / vsize(tx)).toFixed(2), // Display only; selection and RBF use exact cross products.
    outputs: Object.freeze(tx.outputs.map(o => String(o.value))),
    witness: Object.freeze(tx.inputs[0]!.witness.map(w => w.length)) });
}

export function recordPayment(
  ctx: TimelockContext, name: string, tx: Transaction, fee: bigint,
): TimelockContext {
  const response = acceptTransaction(ctx.node, serializeTransaction(tx));
  if (!response.result.ok) throw new Error(response.result.reason);
  return Object.freeze({ ...ctx, node: response.node,
    payments: Object.freeze([...ctx.payments, timelockPayment(name, tx, fee)]) });
}

export function timelockMine(ctx: TimelockContext, maxWeight?: number): TimelockContext {
  const template = buildBlockTemplate(ctx.node, { payoutScript: ctx.plan.people.miner.script,
    ...(maxWeight === undefined ? {} : { maxWeight }) });
  const response = acceptBlock(ctx.node, mineBlock(template));
  if (!response.result.ok) throw new Error(response.result.reason);
  const head = tip(response.node);
  const block = Object.freeze({ height: head.height, hash: head.hash, weight: blockWeight(head.block),
    txids: head.txids, contents: Object.freeze(['coinbase', ...head.txids.slice(1).map(id =>
      ctx.payments.find(p => p.txid === id)!.name)]) });
  return Object.freeze({ ...ctx, node: response.node, blocks: Object.freeze([...ctx.blocks, block]) });
}

export function timelockQueue(ctx: TimelockContext): readonly TimelockQueue[] {
  return Object.freeze(selectByFeeRate([...ctx.node.mempool.values()], Infinity).ordered.map(e =>
    Object.freeze({ ...ctx.payments.find(p => p.txid === e.id)!, status: 'pending' as const })));
}

export function timelockStep(
  before: TimelockContext, ctx: TimelockContext, phase: string, summary: string,
  tries: readonly TimelockTry[] = [], queue = timelockQueue(ctx), milestone = true,
): TimelockStep {
  const height = tip(ctx.node).height;
  return Object.freeze({ id: milestone ? phase : `setup-${height}`, phase, milestone, summary,
    beforeHeight: tip(before.node).height, height, mtp: parentMtp(ctx.node, ctx.node.tipHash),
    mempool: Object.freeze([...ctx.node.mempool.keys()]), queue,
    payments: Object.freeze(ctx.payments.slice(before.payments.length)),
    blocks: Object.freeze(ctx.blocks.slice(before.blocks.length)), tries: Object.freeze([...tries]),
    vault: Object.freeze({ address: ctx.plan.address,
      leafBytes: Object.freeze(ctx.plan.tree.leaves.map(l => l.leaf.script.length)) }) });
}

export function timelockCoin(ctx: TimelockContext, id: string, vout: number): Spendable {
  const outpoint = `${id}:${vout}`;
  return Object.freeze({ outpoint, coin: tip(ctx.node).utxos.get(outpoint)! });
}

export function fundOutputs(
  coin: Spendable, outputs: Transaction['outputs'], changeScript: Uint8Array, key: bigint,
): Readonly<{ tx: Transaction; fee: bigint }> {
  const [id, index] = coin.outpoint.split(':');
  const change = coin.coin.value - outputs.reduce((sum, o) => sum + o.value, 0n);
  const draft: Transaction = { version: 2, locktime: 0,
    inputs: [{ prevTxid: hexToBytes(id!).reverse(), vout: Number(index), scriptSig: new Uint8Array(),
      sequence: 0xffffffff, witness: [new Uint8Array(72), new Uint8Array(33)] }],
    outputs: [...outputs, { value: change, scriptPubKey: changeScript }] };
  const fee = 10n * BigInt(vsize(draft));
  const tx = signP2wpkhInput({ ...draft, outputs: [...outputs,
    { value: change - fee, scriptPubKey: changeScript }] }, 0, coin.coin, key);
  return Object.freeze({ tx, fee });
}
