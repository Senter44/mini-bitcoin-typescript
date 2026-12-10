import { bitsToTarget } from '../block.js';
import type { Network } from '../address.js';

export type ChainParams = Readonly<{
  network: Network; bits: number; powLimit: bigint; halvingInterval: number;
  coinbaseMaturity: number; maxBlockWeight: number; genesisTime: number; blockSpacing: number;
}>;

export const SIM_PARAMS: ChainParams = Object.freeze({
  network: 'regtest', bits: 0x2000ffff, powLimit: bitsToTarget(0x207fffff),
  halvingInterval: 210000, coinbaseMaturity: 100, maxBlockWeight: 4000000,
  genesisTime: 1767225600, blockSpacing: 600,
});
export const MAX_MONEY = 21_000_000n * 100_000_000n;

export function subsidy(height: number, params: ChainParams = SIM_PARAMS): bigint {
  if (!Number.isSafeInteger(height) || height < 0 || !Number.isSafeInteger(params.halvingInterval)
    || params.halvingInterval < 1) throw new RangeError('Invalid subsidy height or halving interval');
  const halvings = Math.floor(height / params.halvingInterval);
  // Trap 2: number shifts truncate to 32 bits and wrap the shift count.
  return halvings >= 64 ? 0n : 5_000_000_000n >> BigInt(halvings);
}
