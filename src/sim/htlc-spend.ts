import { hexToBytes } from '../bytes.js';
import { encodeDER } from '../der.js';
import { sign } from '../ecdsa.js';
import { claimWitness, refundWitness } from '../htlc.js';
import { encodePoint, publicKeyFromPrivate } from '../keys.js';
import { segwitSighash } from '../sighash.js';
import { parseTransaction, serializeTransaction } from '../transaction.js';
import type { Transaction } from '../transaction.js';
import { concat } from '../writer.js';
import type { HtlcContract } from './htlc-plan.js';

export function htlcSpend(
  id: string, contract: HtlcContract, key: bigint, destination: Uint8Array,
  options: Readonly<{ secret?: Uint8Array; locktime?: number; sequence?: number; fee?: bigint }> = {},
): Transaction {
  const script = hexToBytes(contract.script);
  const tx: Transaction = { version: 2, locktime: options.locktime ?? 0,
    inputs: [{ prevTxid: hexToBytes(id).reverse(), vout: 0, scriptSig: new Uint8Array(),
      sequence: options.sequence ?? (options.secret ? 0xffffffff : 0xfffffffe), witness: [] }],
    outputs: [{ value: BigInt(contract.amount) - (options.fee ?? 1500n), scriptPubKey: destination }] };
  const sig = concat(encodeDER(sign(segwitSighash(tx, 0, script, BigInt(contract.amount), 1), key)),
    new Uint8Array([1]));
  const pub = encodePoint(publicKeyFromPrivate(key));
  const witness = options.secret ? claimWitness(sig, pub, options.secret, script)
    : refundWitness(sig, pub, script);
  return withHtlcWitness(tx, witness);
}
export function withHtlcWitness(tx: Transaction, witness: readonly Uint8Array[]): Transaction {
  return parseTransaction(serializeTransaction({ ...tx, inputs: [{ ...tx.inputs[0]!, witness }] })).tx;
}
