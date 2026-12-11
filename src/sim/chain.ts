import { bitsToTarget, blockHash, parseBlock } from '../block.js';
import type { Block } from '../block.js';
import { bytesToHex } from '../bytes.js';
import { parseTransaction, txid } from '../transaction.js';
import { headerChecks, hasWitness } from './block-rules.js';
import { SnapshotMap } from './immutable.js';
import { checkRelay, rebuildMempool } from './mempool.js';
import type { Mempool, MempoolEntry } from './mempool.js';
import type { ChainParams } from './params.js';
import { ALWAYS_ACTIVE, NEVER_ACTIVE, difficultyInterval } from './params.js';
import { nextState, signals } from './versionbits.js';
import { parentMtp, lockContext } from './clock.js';
import { nextWorkRequired } from './difficulty.js';
import type { DeploymentState } from './versionbits.js';
import { reject } from './result.js';
import type { Check, Rejection } from './result.js';
import { coinsFor, UtxoSet } from './utxo.js';
import { checkBlockTransactions } from './validate.js';

export type StoredBlock = Readonly<{
  hash: string; parent: string; block: Block; height: number; totalWork: bigint; utxos: UtxoSet;
  txids: readonly string[]; segwit: DeploymentState | null;
}>;
export type NodeState = Readonly<{
  params: ChainParams; blocks: ReadonlyMap<string, StoredBlock>; tipHash: string; mempool: Mempool;
  clock: number | null;
}>;
export type BlockAccepted = Readonly<{
  ok: true; hash: string; tipChanged: boolean; dropped: readonly string[];
  added: readonly string[]; returned: readonly string[];
}>;
export type BlockResult = BlockAccepted | Rejection;

export function tip(node: NodeState): StoredBlock { return node.blocks.get(node.tipHash)!; }
const parentHash = (block: Block) => bytesToHex(block.header.previousBlockHash.slice().reverse());
const work = (block: Block) => (1n << 256n) / (bitsToTarget(block.header.bits) + 1n);

function initialState(params: ChainParams): DeploymentState | null {
  if (params.ruleset === 'legacy') return null;
  return params.segwit.startTime === ALWAYS_ACTIVE ? 'ACTIVE'
    : params.segwit.startTime === NEVER_ACTIVE ? 'FAILED' : 'DEFINED';
}

export function segwitStateForChild(node: NodeState, parentHash: string): DeploymentState | null {
  const deployment = node.params.segwit;
  const initial = initialState(node.params);
  if (initial !== 'DEFINED') return initial;
  const parent = node.blocks.get(parentHash);
  if (!parent) throw new Error('Deployment parent is unknown');
  const previous = parent.segwit ?? 'DEFINED';
  if ((parent.height + 1) % deployment.period !== 0) return previous;
  // Only the first block of a period transitions, using its own branch's previous period.
  let ancestor: StoredBlock | undefined = parent;
  let count = 0;
  for (let i = 0; ancestor && i < deployment.period; i++) {
    if (previous === 'STARTED' && i < deployment.period
      && signals(ancestor.block.header.version, deployment.bit)) count++;
    ancestor = node.blocks.get(ancestor.parent);
  }
  return nextState(previous, { count, previousMtp: parentMtp(node, parentHash),
    nextHeight: parent.height + 1 }, deployment);
}

function ownParams(params: ChainParams): ChainParams {
  difficultyInterval(params);
  return Object.freeze({ ...params, segwit: Object.freeze({ ...params.segwit }) });
}

/** Restart with new settings, preserving immutable blocks, coins and mempool snapshots. */
export function upgradeNode(node: NodeState, params: ChainParams): NodeState {
  return Object.freeze({ ...node, params: ownParams(params) });
}

export function createNode(params: ChainParams, genesisBytes: Uint8Array): NodeState {
  difficultyInterval(params);
  const block = parseBlock(genesisBytes);
  if (params.ruleset === 'legacy' && block.transactions.some(hasWitness)) {
    throw new Error('Legacy software cannot decode witness data');
  }
  const segwit = initialState(params);
  const checked = headerChecks(block, params, 0, segwit === 'ACTIVE');
  if (!checked.ok) throw new Error(checked.reason);
  if (parentHash(block) !== '00'.repeat(32)) throw new Error('Genesis must have a null parent');
  const transactions = checkBlockTransactions(block, new UtxoSet(), 0, params, segwit === 'ACTIVE');
  if (!transactions.ok) throw new Error(transactions.reason);
  const hash = blockHash(block.header);
  // As in Core, genesis's output is never spendable.
  const genesis = Object.freeze({ hash, parent: parentHash(block), block, height: 0,
    totalWork: work(block), utxos: new UtxoSet(),
    txids: Object.freeze(block.transactions.map(txid)), segwit });
  return Object.freeze({ params: ownParams(params), tipHash: hash, clock: null,
    blocks: new SnapshotMap([[hash, genesis]]), mempool: new SnapshotMap<string, MempoolEntry>() });
}

export function activeChain(node: NodeState): readonly StoredBlock[] {
  const branch: StoredBlock[] = [];
  let head: StoredBlock | undefined = tip(node);
  while (head) { branch.push(head); head = node.blocks.get(head.parent); }
  return Object.freeze(branch.reverse());
}

function changeTip(node: NodeState, next: NodeState): Readonly<{ node: NodeState; result: BlockAccepted }> {
  const before = activeChain(node);
  const after = activeChain(next);
  let common = 0;
  while (common < before.length && common < after.length
    && before[common]!.hash === after[common]!.hash) common++;
  const dropped = before.slice(common);
  const added = after.slice(common);
  const candidates = [...node.mempool.values()].map(e => e.tx);
  const returnedCandidates = dropped.flatMap(b => b.block.transactions.slice(1));
  // Candidates are pending or from dropped blocks; only newly added blocks can confirm them.
  const confirmed = new Set(added.flatMap(b => b.txids));
  const mempool = rebuildMempool([...candidates, ...returnedCandidates], tip(next).utxos,
    tip(next).height, next.params, confirmed, segwitStateForChild(next, next.tipHash) === 'ACTIVE',
    lockContext(next, next.tipHash));
  const returned = returnedCandidates.map(txid).filter(id => mempool.has(id) && !node.mempool.has(id));
  return { node: Object.freeze({ ...next, mempool }), result: Object.freeze({ ok: true,
    hash: next.tipHash, tipChanged: true, dropped: Object.freeze(dropped.map(b => b.hash)),
    added: Object.freeze(added.map(b => b.hash)), returned: Object.freeze([...new Set(returned)]) }) };
}

function connect(node: NodeState, block: Block): Readonly<{ node: NodeState; result: BlockResult }> {
  const parent = node.blocks.get(parentHash(block));
  if (!parent) return { node,
    result: reject('prev-blk-not-found', 'The parent is unknown; orphans are unsupported.') };
  const segwit = segwitStateForChild(node, parent.hash);
  const checked = headerChecks(block, node.params, parent.height + 1, segwit === 'ACTIVE', {
    bits: nextWorkRequired(node, parent.hash), mtp: parentMtp(node, parent.hash),
    parentTime: parent.block.header.timestamp, clock: node.clock,
  });
  if (!checked.ok) return { node, result: checked };
  const valid = checkBlockTransactions(block, parent.utxos, parent.height + 1,
    node.params, segwit === 'ACTIVE', lockContext(node, parent.hash));
  if (!valid.ok) return { node, result: valid };
  const hash = blockHash(block.header);
  const stored = Object.freeze({ hash, parent: parent.hash, height: parent.height + 1, block,
    totalWork: parent.totalWork + work(block), utxos: valid.set,
    txids: Object.freeze(block.transactions.map(txid)), segwit });
  const blocks = new SnapshotMap([...node.blocks, [hash, stored] as const]);
  const changed = stored.totalWork > tip(node).totalWork;
  const next = Object.freeze({ ...node, blocks, tipHash: changed ? hash : node.tipHash });
  // Trap 9: sibling blocks each own a snapshot; ties preserve the first-seen tip.
  if (changed) return changeTip(node, next);
  return { node: next, result: Object.freeze({ ok: true, hash, tipChanged: false,
    dropped: Object.freeze([]), added: Object.freeze([]), returned: Object.freeze([]) }) };
}

export function acceptBlock(
  node: NodeState, raw: Uint8Array,
): Readonly<{ node: NodeState; result: BlockResult }> {
  let block: Block;
  try {
    block = parseBlock(raw);
    if (node.params.ruleset === 'legacy' && block.transactions.some(hasWitness)) {
      throw new Error('Legacy witness encoding');
    }
  }
  catch { return { node, result: reject('decode-failed', 'The block bytes cannot be parsed.') }; }
  return connect(node, block);
}

export function acceptTransaction(
  node: NodeState, raw: Uint8Array,
): Readonly<{ node: NodeState; result: Check }> {
  let parsed: ReturnType<typeof parseTransaction>;
  try {
    parsed = parseTransaction(raw);
    if (parsed.next !== raw.length) throw new Error('Trailing bytes');
    if (node.params.ruleset === 'legacy' && hasWitness(parsed.tx)) throw new Error('Legacy witness encoding');
  } catch { return { node, result: reject('decode-failed', 'The transaction bytes cannot be parsed.') }; }
  const head = tip(node);
  const checked = checkRelay(parsed.tx, node.mempool, head.utxos, head.height + 1, node.params,
    segwitStateForChild(node, node.tipHash) === 'ACTIVE',
    { replace: true, lock: lockContext(node, node.tipHash) });
  if (!checked.ok) return { node, result: checked };
  const replaced = new Set(checked.replaced);
  const mempool = new SnapshotMap([...node.mempool].filter(([id]) => !replaced.has(id))
    .concat([[checked.entry.id, checked.entry]]));
  return { node: Object.freeze({ ...node, mempool }), result: { ok: true } };
}

export function confirmations(node: NodeState, id: string): number {
  const containing = activeChain(node).find(b => b.txids.includes(id));
  return containing ? tip(node).height - containing.height + 1 : 0;
}

export function balance(node: NodeState, script: Uint8Array): bigint {
  return coinsFor(tip(node).utxos, script).reduce((sum, c) => sum + c.coin.value, 0n);
}
