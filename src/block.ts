import { bytesToBigInt, bytesToHex } from './bytes.js';
import { hash256 } from './hash.js';
import { readBytes, readCount, readU32LE } from './reader.js';
import { parseTransaction } from './transaction.js';
import type { Transaction } from './transaction.js';
import { concat, writeU32LE } from './writer.js';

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

export function checkProofOfWork(header: BlockHeader): boolean {
  try {
    const target = bitsToTarget(header.bits);
    const mainnetLimit = 0xffffn << 208n;
    if (target === 0n || target > mainnetLimit) return false;
    // Bitcoin compares the raw digest as a LITTLE-endian integer against target.
    const value = bytesToBigInt(hash256(serializeHeader(header)).reverse());
    return value <= target;
  } catch { return false; }
}
