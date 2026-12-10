import { bytesToHex } from './bytes.js';
import { decodeDER } from './der.js';
import { verify } from './ecdsa.js';
import { hash160 } from './hash.js';
import { decodePoint } from './keys.js';
import { isP2PK, isP2PKH, parseScript } from './script.js';
import { legacySighash } from './sighash.js';
import { txid } from './transaction.js';
import type { Transaction } from './transaction.js';

export type InputVerification = Readonly<{ ok: true }> | Readonly<{ ok: false; reason: string }>;

function spendingData(scriptSig: Uint8Array, script: Uint8Array) {
  const pkh = isP2PKH(script);
  if (!pkh && !isP2PK(script)) throw new Error('Unsupported previous output script');
  const ops = parseScript(scriptSig);
  if (ops.length !== (pkh ? 2 : 1) || ops.some((op) => op.kind !== 'push')) {
    throw new Error('Invalid scriptSig: expected exactly the template data pushes');
  }
  const pushes = ops.map((op) => {
    if (op.kind !== 'push') throw new Error('Expected data push');
    return op.data;
  });
  const pubkey = pkh ? pushes[1]! : script.slice(1, -1);
  if (pkh && bytesToHex(hash160(pubkey)) !== bytesToHex(script.slice(3, 23))) {
    throw new Error('Public key hash160 mismatch');
  }
  const signature = pushes[0]!;
  if (signature.length === 0) throw new Error('Missing signature and hash type');
  return { signature, pubkey };
}

/** Template signature verification only, not UTXO availability or full consensus validation. */
export function verifyInput(tx: Transaction, inputIndex: number, prevTx: Transaction): InputVerification {
  try {
    if (!Number.isInteger(inputIndex) || inputIndex < 0 || inputIndex >= tx.inputs.length) {
      throw new RangeError('Invalid input index');
    }
    const input = tx.inputs[inputIndex]!;
    // Outpoints store raw digest order; txid() returns reversed display hex.
    if (bytesToHex(new Uint8Array(input.prevTxid).reverse()) !== txid(prevTx)) {
      throw new Error('Previous transaction txid does not match outpoint');
    }
    if (!Number.isInteger(input.vout) || input.vout < 0 || input.vout >= prevTx.outputs.length) {
      throw new RangeError('Previous output index out of range');
    }
    const script = prevTx.outputs[input.vout]!.scriptPubKey;
    const { signature, pubkey } = spendingData(input.scriptSig, script);
    const hashType = signature[signature.length - 1]!;
    const digest = legacySighash(tx, inputIndex, script, hashType);
    // Pass the digest AS PRODUCED: verify reads it big-endian and must not rehash it.
    const ok = verify(decodeDER(signature.slice(0, -1)), digest, decodePoint(pubkey));
    return ok ? { ok: true } : { ok: false, reason: 'Invalid signature' };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : 'Invalid input data' };
  }
}
