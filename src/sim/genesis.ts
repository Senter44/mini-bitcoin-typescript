import type { ChainParams } from './params.js';
import { ALWAYS_ACTIVE } from './params.js';
import { mineBlock } from './miner.js';

export function makeGenesis(params: ChainParams): Uint8Array {
  const message = new TextEncoder().encode('mini bitcoin genesis');
  return mineBlock({ params, height: 0, parentHash: '00'.repeat(32), fees: 0n, transactions: [],
    witness: params.segwit.startTime === ALWAYS_ACTIVE,
    payoutScript: new Uint8Array([0x6a, message.length, ...message]) });
}
