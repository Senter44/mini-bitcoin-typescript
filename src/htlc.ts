import { scriptNumberPush } from './timelock.js';
import { concat } from './writer.js';

/** BIP 199 with SHA-256: secret + receiver key, or CLTV + sender key. */
export function htlcScript(options: Readonly<{
  hash: Uint8Array; receiverPkh: Uint8Array; senderPkh: Uint8Array; expiry: bigint;
}>): Uint8Array {
  const { hash, receiverPkh, senderPkh, expiry } = options;
  if (hash.length !== 32 || receiverPkh.length !== 20 || senderPkh.length !== 20) {
    throw new RangeError('HTLC needs a 32-byte hash and two 20-byte key hashes');
  }
  return concat(new Uint8Array([99, 168, 32]), hash, new Uint8Array([136, 118, 169, 20]), receiverPkh,
    new Uint8Array([103]), scriptNumberPush(expiry), new Uint8Array([177, 117, 118, 169, 20]), senderPkh,
    new Uint8Array([104, 136, 172]));
}
export function claimWitness(sig: Uint8Array, pubkey: Uint8Array, secret: Uint8Array, script: Uint8Array) {
  return Object.freeze([sig, pubkey, secret, new Uint8Array([1]), script].map(b => b.slice()));
}
export function refundWitness(sig: Uint8Array, pubkey: Uint8Array, script: Uint8Array) {
  return Object.freeze([sig, pubkey, new Uint8Array(), script].map(b => b.slice()));
}
