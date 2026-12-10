import { blockHash, blockWeight, checkProofOfWork, merkleRoot, serializeHeader } from '../block.js';
import type { Block } from '../block.js';
import { hexToBytes } from '../bytes.js';
import { hash256 } from '../hash.js';
import { parseTransaction, serializeTransaction, txid } from '../transaction.js';
import type { Transaction, TxOutput } from '../transaction.js';
import { concat, writeCompactSize } from '../writer.js';
import { tip, segwitStateForChild } from './chain.js';
import type { NodeState } from './chain.js';
import { buildCoinbase } from './coinbase.js';
import type { ChainParams } from './params.js';
import { subsidy } from './params.js';
import { blockVersion } from './versionbits.js';
import { nextWorkRequired } from './difficulty.js';
import { parentMtp } from './clock.js';

export type FeeEntry = Readonly<{ id: string; weight: number; fee: bigint }>;
export type BlockTemplate = Readonly<{
  params: ChainParams; height: number; parentHash: string; payoutScript: Uint8Array;
  transactions: readonly Transaction[]; fees: bigint;
  version?: number; witness?: boolean; extraOutputs?: readonly TxOutput[];
  bits?: number; time?: number;
}>;

export function selectByFeeRate<T extends FeeEntry>(entries: readonly T[], capacityWeight: number) {
  // Stable sort retains first-seen order for equal rational rates; never divide or use floats.
  const ordered = [...entries].sort((a, b) => {
    const difference = a.fee * BigInt(b.weight) - b.fee * BigInt(a.weight);
    return difference === 0n ? 0 : difference > 0n ? -1 : 1;
  });
  const selected: T[] = [];
  let used = 0;
  let fees = 0n;
  for (const entry of ordered) {
    if (used + entry.weight > capacityWeight) continue;
    selected.push(entry); used += entry.weight; fees += entry.fee;
  }
  return Object.freeze({ ordered: Object.freeze(ordered),
    selected: Object.freeze(selected), weight: used, fees });
}

export function assembleBlock(template: BlockTemplate, extraNonce = 0): Block {
  // Trap 7: zero coinbase wtxid leaf breaks the commitment's circular dependency.
  const root = merkleRoot([new Uint8Array(32),
    ...template.transactions.map(tx => hash256(serializeTransaction(tx)))]);
  const coinbase = buildCoinbase({ height: template.height,
    value: subsidy(template.height, template.params) + template.fees,
    payoutScript: template.payoutScript, extraNonce,
    extraOutputs: template.extraOutputs ?? [],
    ...(template.witness === false ? {}
      : { witnessCommitment: hash256(concat(root, new Uint8Array(32))) }) });
  const transactions = Object.freeze([coinbase, ...template.transactions]);
  return Object.freeze({ transactions, header: Object.freeze({ version: template.version ?? 0x20000000,
    previousBlockHash: hexToBytes(template.parentHash).reverse(),
    merkleRoot: merkleRoot(transactions.map(tx => hexToBytes(txid(tx)).reverse())),
    timestamp: template.time ?? template.params.genesisTime + template.params.blockSpacing * template.height,
    bits: template.bits ?? template.params.bits, nonce: 0 }) });
}

export function buildBlockTemplate(
  node: NodeState, options: Readonly<{
    payoutScript: Uint8Array; maxWeight?: number; signal?: boolean; extraOutputs?: readonly TxOutput[];
  }>,
): BlockTemplate {
  const limit = Math.min(options.maxWeight ?? node.params.maxBlockWeight, node.params.maxBlockWeight);
  const payout = options.payoutScript.slice();
  const state = segwitStateForChild(node, node.tipHash);
  const extraOutputs = Object.freeze((options.extraOutputs ?? []).map(output => {
    const script = output.scriptPubKey.slice();
    return Object.freeze({ value: output.value, get scriptPubKey() { return script.slice(); } });
  }));
  const base: BlockTemplate = { params: node.params, height: tip(node).height + 1, parentHash: node.tipHash,
    bits: nextWorkRequired(node, node.tipHash),
    time: Math.max(parentMtp(node, node.tipHash) + 1,
      node.params.genesisTime + node.params.blockSpacing * (tip(node).height + 1)),
    version: blockVersion(state, node.params.segwit.bit, options.signal ?? true),
    witness: state === 'ACTIVE', extraOutputs,
    get payoutScript() { return payout.slice(); }, transactions: Object.freeze([]), fees: 0n };
  const overhead = blockWeight(assembleBlock(base));
  if (limit < overhead) throw new RangeError('Block cap cannot fit its header and coinbase');
  const ordered = selectByFeeRate([...node.mempool.values()], limit - overhead).ordered;
  const transactions: Transaction[] = [];
  let used = overhead;
  let fees = 0n;
  for (const entry of ordered) {
    // Include CompactSize growth at 253 transactions in the whole-block cap too.
    const countExtra = (writeCompactSize(BigInt(transactions.length + 2)).length - 1) * 4;
    if (used + entry.weight + countExtra > limit) continue;
    transactions.push(parseTransaction(serializeTransaction(entry.tx)).tx);
    used += entry.weight; fees += entry.fee;
  }
  return Object.freeze({ ...base, get payoutScript() { return payout.slice(); },
    transactions: Object.freeze(transactions), fees });
}

export function serializeBlock(block: Block): Uint8Array {
  const parts = [serializeHeader(block.header), writeCompactSize(BigInt(block.transactions.length)),
    ...block.transactions.map(serializeTransaction)];
  const raw = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let offset = 0;
  for (const part of parts) { raw.set(part, offset); offset += part.length; }
  return raw;
}

export function mineBlockWithStats(
  template: BlockTemplate, options: Readonly<{ noncesPerExtraNonce?: number }> = {},
) {
  const count = options.noncesPerExtraNonce ?? 0x100000000;
  if (!Number.isInteger(count) || count < 1 || count > 0x100000000) {
    throw new RangeError('Invalid nonce budget');
  }
  let tries = 0;
  for (let extraNonce = 0; extraNonce <= 0xffffffff; extraNonce++) {
    // Trap 8: rebuild BOTH coinbase and merkle root on every extra-nonce rollover.
    const block = assembleBlock(template, extraNonce);
    for (let nonce = 0; nonce < count; nonce++) {
      tries++;
      const header = { ...block.header, nonce };
      if (checkProofOfWork(header, template.params.powLimit)) {
        const raw = serializeBlock({ ...block, header });
        return Object.freeze({ get raw() { return raw.slice(); }, nonce, tries, extraNonce,
          hash: blockHash(header) });
      }
    }
  }
  throw new Error('Extra-nonce space exhausted');
}

export function mineBlock(template: BlockTemplate, options: Readonly<{ noncesPerExtraNonce?: number }> = {}) {
  return mineBlockWithStats(template, options).raw;
}
