import { readFileSync } from 'node:fs';

type Metadata = Readonly<{
  chain: 'main' | 'testnet4' | 'signet' | 'regtest';
  isPrivkey: boolean;
  isCompressed?: boolean;
  tryCaseFlip?: boolean;
}>;
type Checksums = Readonly<{
  valid: readonly string[];
  invalid: readonly Readonly<{ string: string; reason: string }>[];
}>;
type Fixtures = Readonly<{
  base58: readonly (readonly [string, string])[];
  keyIoValid: readonly (readonly [string, string, Metadata])[];
  keyIoInvalid: readonly (readonly [string])[];
  bech32: Checksums;
  bech32m: Checksums;
  segwit: Readonly<{
    valid: readonly Readonly<{ address: string; scriptPubKey: string }>[];
    invalid: readonly Readonly<{ address: string; reason: string }>[];
  }>;
  mainnetOutputs: readonly Readonly<{
    txid: string; vout: number; type: string; scriptPubKey: string; address: string | null;
  }>[];
}>;
export const vectors = JSON.parse(readFileSync(
  new URL('./fixtures/addresses.json', import.meta.url), 'utf8',
)) as Fixtures;
export const networks = ['mainnet', 'testnet', 'regtest'] as const;
export const chainNetwork = {
  main: 'mainnet', testnet4: 'testnet', signet: 'testnet', regtest: 'regtest',
} as const;
