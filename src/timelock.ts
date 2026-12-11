import type { Transaction } from './transaction.js';

export const LOCKTIME_THRESHOLD = 500000000;
export const SEQUENCE_FINAL = 0xffffffff;
export const SEQUENCE_DISABLE_FLAG = 0x80000000;
export const SEQUENCE_TYPE_FLAG = 0x00400000;
export const SEQUENCE_MASK = 0xffff;
export const SEQUENCE_GRANULARITY = 9;
export type SequenceLocks = Readonly<{ minHeight: number; minTime: number }>;

export function isFinalTx(tx: Transaction, height: number, cutoff: number): boolean {
  // Lock 107 names the LAST forbidden height; relay checks tip + 1, not the current tip.
  return tx.locktime === 0 || tx.locktime < (tx.locktime < LOCKTIME_THRESHOLD ? height : cutoff)
    || tx.inputs.every(input => input.sequence === SEQUENCE_FINAL);
}

export function sequenceLocks(
  tx: Transaction, coinHeights: readonly number[], mtpAt: (height: number) => number,
): SequenceLocks {
  let minHeight = -1; let minTime = -1;
  // Parsed versions are signed int32; BIP 68 compares their unsigned interpretation.
  if ((tx.version >>> 0) >= 2) for (const [i, input] of tx.inputs.entries()) {
    const sequence = input.sequence;
    if (sequence & SEQUENCE_DISABLE_FLAG) continue;
    const relative = sequence & SEQUENCE_MASK;
    if (sequence & SEQUENCE_TYPE_FLAG) {
      // Time starts at the MTP BEFORE the coin's block, clamped to genesis.
      const start = mtpAt(Math.max(coinHeights[i]! - 1, 0));
      minTime = Math.max(minTime, start + relative * 2 ** SEQUENCE_GRANULARITY - 1);
    } else {
      // Six confirmations: first allowed block is coinHeight + 6, not coinHeight + 5.
      minHeight = Math.max(minHeight, coinHeights[i]! + relative - 1);
    }
  }
  return Object.freeze({ minHeight, minTime });
}

export function sequenceLocksPass(locks: SequenceLocks, height: number, parentMtp: number): boolean {
  return locks.minHeight < height && locks.minTime < parentMtp;
}

export function scriptNumberPush(value: bigint): Uint8Array {
  if (value === 0n) return new Uint8Array([0]);
  if (value === -1n) return new Uint8Array([0x4f]);
  if (value >= 1n && value <= 16n) return new Uint8Array([0x50 + Number(value)]);
  const bytes: number[] = [];
  let magnitude = value < 0n ? -value : value;
  while (magnitude) { bytes.push(Number(magnitude & 255n)); magnitude >>= 8n; }
  // Script integers use sign magnitude, never two's complement.
  if (bytes.at(-1)! & 0x80) bytes.push(value < 0n ? 0x80 : 0);
  else if (value < 0n) bytes[bytes.length - 1]! |= 0x80;
  if (bytes.length > 75) throw new RangeError('Script number exceeds a direct push');
  return new Uint8Array([bytes.length, ...bytes]);
}

export function decodeScriptNumber(bytes: Uint8Array, maxSize = 5): bigint {
  // CLTV/CSV allow five bytes, unlike ordinary four-byte arithmetic script numbers.
  if (bytes.length > maxSize) throw new RangeError('Script number exceeds maximum size');
  let value = 0n;
  for (const [i, byte] of bytes.entries()) value |= BigInt(byte) << BigInt(8 * i);
  if (bytes.length && bytes.at(-1)! & 0x80) {
    return -(value & ~(0x80n << BigInt(8 * (bytes.length - 1))));
  }
  return value;
}

export function checkLockTimeVerify(n: bigint, tx: Transaction, index: number): void {
  if (n < 0n) throw new Error('Negative locktime');
  // Heights and dates cannot mix. This input must not disable the transaction's absolute lock.
  if ((n < BigInt(LOCKTIME_THRESHOLD)) !== (tx.locktime < LOCKTIME_THRESHOLD)
    || n > BigInt(tx.locktime) || tx.inputs[index]!.sequence === SEQUENCE_FINAL) {
    throw new Error('Locktime requirement not satisfied');
  }
}

export function checkSequenceVerify(n: bigint, tx: Transaction, index: number): void {
  // Negative first: -2 has bit 31 in two's complement, but is NOT a disabling NOP.
  if (n < 0n) throw new Error('Negative locktime');
  if (n & BigInt(SEQUENCE_DISABLE_FLAG)) return;
  const sequence = tx.inputs[index]!.sequence;
  const mask = SEQUENCE_TYPE_FLAG | SEQUENCE_MASK;
  const required = n & BigInt(mask);
  const actual = BigInt(sequence & mask);
  if ((tx.version >>> 0) < 2 || (sequence & SEQUENCE_DISABLE_FLAG)
    || (required & BigInt(SEQUENCE_TYPE_FLAG)) !== (actual & BigInt(SEQUENCE_TYPE_FLAG))
    || required > actual) throw new Error('Locktime requirement not satisfied');
}
