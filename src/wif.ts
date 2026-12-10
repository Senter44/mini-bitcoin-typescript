import { NETWORKS } from './address.js';
import type { Network } from './address.js';
import { base58CheckEncode, base58CheckDecode } from './base58.js';
import { bigIntToBytes, bytesToBigInt } from './bytes.js';
import { N } from './field.js';

export type WifKey = Readonly<{ privateKey: bigint; compressed: boolean }>;

function validateKey(d: bigint): void {
  if (d < 1n || d >= N) throw new RangeError('Private key must satisfy 1 <= d < N');
}

export function encodeWif(d: bigint, options: Readonly<{ compressed: boolean; network: Network }>): string {
  validateKey(d);
  return base58CheckEncode(new Uint8Array([
    NETWORKS[options.network].wif, ...bigIntToBytes(d), ...(options.compressed ? [1] : []),
  ]));
}

export function decodeWif(encoded: string, network: Network): WifKey {
  const payload = base58CheckDecode(encoded);
  if (payload.length !== 33 && payload.length !== 34) throw new RangeError('Invalid WIF payload length');
  if (payload[0] !== NETWORKS[network].wif) throw new Error('WIF version does not match network');
  const compressed = payload.length === 34;
  if (compressed && payload[33] !== 1) throw new Error('Invalid WIF compression marker');
  const privateKey = bytesToBigInt(payload.slice(1, 33));
  validateKey(privateKey);
  return Object.freeze({ privateKey, compressed });
}
