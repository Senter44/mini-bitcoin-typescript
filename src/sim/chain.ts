import {
  bitsToTarget, blockHash, blockWeight, checkProofOfWork, checkWitnessCommitment,
  findWitnessCommitment, merkleRoot, parseBlock,
} from '../block.js';
import type { Block } from '../block.js';
import { bytesToHex, hexToBytes } from '../bytes.js';
import { parseTransaction, txid } from '../transaction.js';
import { isCoinbase } from './coinbase.js';
import { SnapshotMap } from './immutable.js';
import { checkRelay, rebuildMempool } from './mempool.js';
import type { Mempool, MempoolEntry } from './mempool.js';
import type { ChainParams } from './params.js';
import { reject } from './result.js';
import type { Check, Rejection } from './result.js';
import { coinsFor, UtxoSet } from './utxo.js';
import { checkBlockTransactions } from './validate.js';

export type StoredBlock = Readonly<{
  hash: string; parent: string; block: Block; height: number; totalWork: bigint; utxos: UtxoSet;
}>;
export type NodeState = Readonly<{
  params: ChainParams; blocks: ReadonlyMap<string, StoredBlock>; tipHash: string; mempool: Mempool;
}>;
export type BlockAccepted = Readonly<{
  ok: true; hash: string; tipChanged: boolean; dropped: readonly string[];
  added: readonly string[]; returned: readonly string[];
}>;
export type BlockResult = BlockAccepted | Rejection;

export function tip(node: NodeState): StoredBlock { return node.blocks.get(node.tipHash)!; }
const parentHash = (block: Block) => bytesToHex(block.header.previousBlockHash.slice().reverse());
const work = (block: Block) => (1n << 256n) / (bitsToTarget(block.header.bits) + 1n);

function headerChecks(block: Block, params: ChainParams): Check {
  if (block.header.bits !== params.bits) return reject('bad-diffbits', 'The difficulty bits are incorrect.');
  // Trap 11: mainnet remains the library default; simulation explicitly supplies its own limit.
  if (!checkProofOfWork(block.header, params.powLimit)) {
    return reject('high-hash', 'The hash exceeds target.');
  }
  if (!block.transactions.length) return reject('bad-cb-missing', 'The block has no coinbase transaction.');
  const root = merkleRoot(block.transactions.map(tx => hexToBytes(txid(tx)).reverse()));
  if (bytesToHex(root) !== bytesToHex(block.header.merkleRoot)) {
    return reject('bad-txnmrklroot', 'The transaction merkle root does not match.');
  }
  if (!isCoinbase(block.transactions[0]!)) return reject('bad-cb-missing', 'Coinbase must be first.');
  if (block.transactions.slice(1).some(isCoinbase)) {
    return reject('bad-cb-multiple', 'A block may contain only one coinbase.');
  }
  const witness = checkWitnessCommitment(block);
  if (!witness.ok) {
    const coinbase = block.transactions[0]!;
    const reserved = coinbase.inputs[0]!.witness;
    const code = !findWitnessCommitment(coinbase) ? 'unexpected-witness'
      : reserved.length !== 1 || reserved[0]!.length !== 32 ? 'bad-witness-nonce-size'
        : 'bad-witness-merkle-match';
    return reject(code, `${witness.reason}.`);
  }
  if (blockWeight(block) > params.maxBlockWeight) return reject('bad-blk-weight', 'The block is too heavy.');
  return { ok: true };
}

export function createNode(params: ChainParams, genesisBytes: Uint8Array): NodeState {
  const block = parseBlock(genesisBytes);
  const checked = headerChecks(block, params);
  if (!checked.ok) throw new Error(checked.reason);
  if (parentHash(block) !== '00'.repeat(32)) throw new Error('Genesis must have a null parent');
  const transactions = checkBlockTransactions(block, new UtxoSet(), 0, params);
  if (!transactions.ok) throw new Error(transactions.reason);
  const hash = blockHash(block.header);
  // As in Core, genesis's output is never spendable.
  const genesis = Object.freeze({ hash, parent: parentHash(block), block, height: 0,
    totalWork: work(block), utxos: new UtxoSet() });
  return Object.freeze({ params: Object.freeze({ ...params }), tipHash: hash,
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
  const confirmed = new Set(after.flatMap(b => b.block.transactions.map(txid)));
  const mempool = rebuildMempool([...candidates, ...returnedCandidates], tip(next).utxos,
    tip(next).height, next.params, confirmed);
  const returned = returnedCandidates.map(txid).filter(id => mempool.has(id) && !node.mempool.has(id));
  return { node: Object.freeze({ ...next, mempool }), result: Object.freeze({ ok: true,
    hash: next.tipHash, tipChanged: true, dropped: Object.freeze(dropped.map(b => b.hash)),
    added: Object.freeze(added.map(b => b.hash)), returned: Object.freeze([...new Set(returned)]) }) };
}

function connect(node: NodeState, block: Block): Readonly<{ node: NodeState; result: BlockResult }> {
  const parent = node.blocks.get(parentHash(block));
  if (!parent) return { node,
    result: reject('prev-blk-not-found', 'The parent is unknown; orphans are unsupported.') };
  const checked = headerChecks(block, node.params);
  if (!checked.ok) return { node, result: checked };
  const valid = checkBlockTransactions(block, parent.utxos, parent.height + 1, node.params);
  if (!valid.ok) return { node, result: valid };
  const hash = blockHash(block.header);
  const stored = Object.freeze({ hash, parent: parent.hash, height: parent.height + 1, block,
    totalWork: parent.totalWork + work(block), utxos: valid.set });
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
  try { block = parseBlock(raw); }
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
  } catch { return { node, result: reject('decode-failed', 'The transaction bytes cannot be parsed.') }; }
  const head = tip(node);
  const checked = checkRelay(parsed.tx, node.mempool, head.utxos, head.height + 1, node.params);
  if (!checked.ok) return { node, result: checked };
  const mempool = new SnapshotMap([...node.mempool, [checked.entry.id, checked.entry] as const]);
  return { node: Object.freeze({ ...node, mempool }), result: { ok: true } };
}

export function confirmations(node: NodeState, id: string): number {
  const containing = activeChain(node).find(b => b.block.transactions.some(tx => txid(tx) === id));
  return containing ? tip(node).height - containing.height + 1 : 0;
}

export function balance(node: NodeState, script: Uint8Array): bigint {
  return coinsFor(tip(node).utxos, script).reduce((sum, c) => sum + c.coin.value, 0n);
}
