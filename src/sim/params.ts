import { bitsToTarget } from '../block.js';
import type { Network } from '../address.js';

export const ALWAYS_ACTIVE = -1;
export const NEVER_ACTIVE = -2;
export const NO_TIMEOUT = Number.MAX_SAFE_INTEGER;
export type Deployment = Readonly<{
  bit: number; startTime: number; timeout: number; period: number; threshold: number;
  minActivationHeight: number;
}>;

export type ChainParams = Readonly<{
  network: Network; bits: number; powLimit: bigint; halvingInterval: number;
  coinbaseMaturity: number; maxBlockWeight: number; genesisTime: number; blockSpacing: number;
  ruleset: 'segwit' | 'legacy'; segwit: Deployment; forkHeight: number | null;
}>;

export const SIM_PARAMS: ChainParams = Object.freeze({
  network: 'regtest', bits: 0x2000ffff, powLimit: bitsToTarget(0x207fffff),
  halvingInterval: 210000, coinbaseMaturity: 100, maxBlockWeight: 4000000,
  genesisTime: 1767225600, blockSpacing: 600,
  ruleset: 'segwit', forkHeight: null,
  segwit: Object.freeze({ bit: 1, startTime: ALWAYS_ACTIVE, timeout: NO_TIMEOUT,
    period: 144, threshold: 108, minActivationHeight: 0 }),
});
// Sixteen blocks keep the story short; 12/16 retains regtest's 108/144 (75%) threshold.
export const UPGRADE_PARAMS: ChainParams = Object.freeze({ ...SIM_PARAMS,
  segwit: Object.freeze({ bit: 1, startTime: SIM_PARAMS.genesisTime + 6000,
    timeout: SIM_PARAMS.genesisTime + 86400, period: 16, threshold: 12, minActivationHeight: 0 }) });
export const LEGACY_PARAMS: ChainParams = Object.freeze({ ...UPGRADE_PARAMS, ruleset: 'legacy' });
export const BIG_BLOCK_PARAMS: ChainParams = Object.freeze({ ...UPGRADE_PARAMS,
  maxBlockWeight: 8000000, forkHeight: 104 });
export const MAX_MONEY = 21_000_000n * 100_000_000n;

export function subsidy(height: number, params: ChainParams = SIM_PARAMS): bigint {
  if (!Number.isSafeInteger(height) || height < 0 || !Number.isSafeInteger(params.halvingInterval)
    || params.halvingInterval < 1) throw new RangeError('Invalid subsidy height or halving interval');
  const halvings = Math.floor(height / params.halvingInterval);
  // Trap 2: number shifts truncate to 32 bits and wrap the shift count.
  return halvings >= 64 ? 0n : 5_000_000_000n >> BigInt(halvings);
}
