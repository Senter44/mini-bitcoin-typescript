import { hash256, serializeHeader, bytesToBigInt } from '../../src/index.js';
import type { BlockHeader } from '../../src/index.js';

/** next may be 2^32: an exhausted nonce space must never wrap and repeat work. */
export function mineBatch(header: BlockHeader, startNonce: number, count: number, target: bigint): Readonly<{
  found: number | null;
  next: number;
  lastHash: Uint8Array | null;
}> {
  if (
    !Number.isInteger(startNonce) || startNonce < 0 || startNonce > 0x100000000
    || !Number.isSafeInteger(count) || count < 0 || target < 0n || target >= 1n << 256n
  ) {
    throw new RangeError('Invalid mining range or target');
  }

  const end = Math.min(0x100000000, startNonce + count);
  let lastHash: Uint8Array | null = null;

  for (let nonce = startNonce; nonce < end; nonce++) {
    lastHash = hash256(serializeHeader({
      ...header,
      nonce
    }));

    if (bytesToBigInt(lastHash.slice().reverse()) <= target) return {
      found: nonce,
      next: nonce + 1,
      lastHash
    };
  }

  return {
    found: null,
    next: end,
    lastHash
  };
}
