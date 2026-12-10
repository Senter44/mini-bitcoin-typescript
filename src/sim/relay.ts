import { parseBlock, serializeHeader } from '../block.js';
import type { Block } from '../block.js';
import { parseTransaction, serializeWithoutWitness } from '../transaction.js';
import { writeCompactSize } from '../writer.js';
import type { NodeState } from './chain.js';

export function serializeBlockWithoutWitness(block: Block): Uint8Array {
  const parts = [serializeHeader(block.header), writeCompactSize(BigInt(block.transactions.length)),
    ...block.transactions.map(serializeWithoutWitness)];
  const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.length; }
  return bytes;
}

export function relayBytes(target: NodeState, kind: 'block' | 'tx', raw: Uint8Array): Uint8Array {
  // Peers without witness support receive stripped bytes: txid, merkle root and header stay identical.
  if (target.params.ruleset !== 'legacy') return raw.slice();
  if (kind === 'block') return serializeBlockWithoutWitness(parseBlock(raw));
  const parsed = parseTransaction(raw);
  if (parsed.next !== raw.length) throw new Error('Trailing transaction bytes');
  return serializeWithoutWitness(parsed.tx);
}
