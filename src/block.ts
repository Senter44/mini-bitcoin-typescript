import { bytesToBigInt, bytesToHex } from './bytes.js';
import { hash256 } from './hash.js';
import { readBytes, readCount, readU32LE } from './reader.js';
import { parseTransaction, serializeTransaction, weight } from './transaction.js';
import type { Transaction } from './transaction.js';
import { concat, writeCompactSize, writeU32LE } from './writer.js';

export type BlockHeader = Readonly<{
  version: number; previousBlockHash: Uint8Array; merkleRoot: Uint8Array;
  timestamp: number; bits: number; nonce: number;
}>;
export type Block = Readonly<{ header: BlockHeader; transactions: readonly Transaction[] }>;

export function parseHeader(bytes: Uint8Array, offset = 0): Readonly<{ header: BlockHeader; next: number }> {
  const raw = readBytes(bytes, 80, offset);
  const previous = raw.value.slice(4, 36);
  const root = raw.value.slice(36, 68);
  const header = Object.freeze({
    version: readU32LE(raw.value).value | 0,
    get previousBlockHash() { return previous.slice(); },
    get merkleRoot() { return root.slice(); },
    timestamp: readU32LE(raw.value, 68).value,
    bits: readU32LE(raw.value, 72).value, nonce: readU32LE(raw.value, 76).value,
  });
  return { header, next: raw.next };
}

export function parseBlock(bytes: Uint8Array): Block {
  const parsed = parseHeader(bytes);
  const count = readCount(bytes, parsed.next, 10);
  const transactions: Transaction[] = [];
  let next = count.next;
  for (let i = 0; i < count.value; i++) {
    const result = parseTransaction(bytes, next);
    transactions.push(result.tx); next = result.next;
  }
  if (next !== bytes.length) throw new RangeError('Trailing block bytes');
  return Object.freeze({ header: parsed.header, transactions: Object.freeze(transactions) });
}

export function serializeHeader(header: BlockHeader): Uint8Array {
  if (!Number.isInteger(header.version) || header.version < -0x80000000 || header.version > 0x7fffffff) {
    throw new RangeError('Header version must be int32');
  }
  const previous = header.previousBlockHash;
  const root = header.merkleRoot;
  if (previous.length !== 32 || root.length !== 32) throw new RangeError('Header hashes must be 32 bytes');
  return concat(writeU32LE(header.version >>> 0), previous, root,
    writeU32LE(header.timestamp), writeU32LE(header.bits), writeU32LE(header.nonce));
}

export function blockHash(header: BlockHeader): string {
  // Reversal belongs at the display boundary, never before hashing.
  return bytesToHex(hash256(serializeHeader(header)).reverse());
}

/** Input and output hashes use internal order. Duplicate the last hash at EVERY odd level. */
export function merkleRoot(txidsBytes: readonly Uint8Array[]): Uint8Array {
  if (txidsBytes.length === 0 || txidsBytes.some((hash) => hash.length !== 32)) {
    throw new RangeError('Merkle tree needs nonempty 32-byte hashes');
  }
  let level: Uint8Array[] = txidsBytes.map((hash) => new Uint8Array(hash));
  while (level.length > 1) {
    const next: Uint8Array[] = [];
    for (let i = 0; i < level.length; i += 2) {
      next.push(hash256(concat(level[i]!, level[i + 1] ?? level[i]!)));
    }
    level = next;
  }
  return level[0]!;
}

/** Core SetCompact semantics: sign/overflow depend on the effective mantissa. */
export function bitsToTarget(bits: number): bigint {
  if (!Number.isInteger(bits) || bits < 0 || bits > 0xffffffff) throw new RangeError('Invalid compact bits');
  const size = bits >>> 24;
  let word = bits & 0x007fffff;
  if (size <= 3) word >>>= 8 * (3 - size);
  if (word !== 0 && (bits & 0x00800000) !== 0) throw new RangeError('Negative compact target');
  if (word !== 0 && (size > 34 || (word > 0xff && size > 33) || (word > 0xffff && size > 32))) {
    throw new RangeError('Compact target overflow');
  }
  return size <= 3 ? BigInt(word) : BigInt(word) << BigInt(8 * (size - 3));
}

export const MAINNET_POW_LIMIT = 0xffffn << 208n;

/** Core GetCompact: discard low bytes, reserving the mantissa's high bit for the sign. */
export function targetToBits(target: bigint): number {
  if (target < 0n || target >= 1n << 256n) throw new RangeError('Target outside uint256');
  if (target === 0n) return 0;
  let size = Math.ceil(target.toString(2).length / 8);
  let word = Number(size <= 3 ? target << BigInt(8 * (3 - size))
    : target >> BigInt(8 * (size - 3)));
  // Truncation is intentional; a set sign bit needs another exponent byte.
  if (word & 0x00800000) { word >>>= 8; size++; }
  return ((size << 24) | word) >>> 0;
}

export function checkProofOfWork(header: BlockHeader, powLimit = MAINNET_POW_LIMIT): boolean {
  try {
    const target = bitsToTarget(header.bits);
    if (target === 0n || target > powLimit) return false;
    // Bitcoin compares the raw digest as a LITTLE-endian integer against target.
    const value = bytesToBigInt(hash256(serializeHeader(header)).reverse());
    return value <= target;
  } catch { return false; }
}

export function witnessMerkleRoot(block: Block): Uint8Array {
  // The coinbase leaf is zero, avoiding a circular dependency on its own commitment.
  return merkleRoot(block.transactions.map((tx, i) =>
    i === 0 ? new Uint8Array(32) : hash256(serializeTransaction(tx))));
}

/** Highest matching output wins; return only its 32 commitment bytes. */
export function findWitnessCommitment(coinbase: Transaction): Uint8Array | undefined {
  return coinbase.outputs.filter(o => o.scriptPubKey.length >= 38
    && bytesToHex(o.scriptPubKey.slice(0, 6)) === '6a24aa21a9ed').at(-1)?.scriptPubKey.slice(6, 38);
}

export function checkWitnessCommitment(block: Block): { ok: true } | { ok: false; reason: string } {
  try {
    const coinbase = block.transactions[0];
    if (!coinbase) throw new Error('Missing coinbase transaction');
    // Highest output index wins. Extra bytes after the 32-byte commitment are permitted.
    const commitment = findWitnessCommitment(coinbase);
    if (!commitment) {
      if (block.transactions.some(tx => tx.inputs.some(i => i.witness.length > 0))) {
        throw new Error('Missing witness commitment');
      }
      return { ok: true };
    }
    const reserved = coinbase.inputs[0]?.witness;
    if (coinbase.inputs.length !== 1 || reserved?.length !== 1 || reserved[0]!.length !== 32) {
      throw new Error('Coinbase reserved value must be a single 32-byte witness item');
    }
    const computed = hash256(concat(witnessMerkleRoot(block), reserved[0]!));
    if (bytesToHex(computed) !== bytesToHex(commitment)) {
      throw new Error('Witness commitment mismatch');
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : 'Invalid witness commitment data' };
  }
}

export function blockWeight(block: Block): number {
  return (80 + writeCompactSize(BigInt(block.transactions.length)).length) * 4
    + block.transactions.reduce((sum, tx) => sum + weight(tx), 0);
}
