import { createHash, createHmac } from 'node:crypto';
import * as secp from '@noble/secp256k1';

export const SEED = 'mini-bitcoin-batch-1-v1';
export function sample(label: string): Uint8Array {
  return createHash('sha256').update(`${SEED}:${label}`).digest();
}

// Noble v3 needs these hooks for its synchronous API. Never use it in src/.
secp.hashes.sha256 = (message) => createHash('sha256').update(message).digest();
secp.hashes.hmacSha256 = (key, message) =>
  createHmac('sha256', key).update(message).digest();
export { secp };
