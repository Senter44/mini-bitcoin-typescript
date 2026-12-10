import type { Transaction, TxInput, TxOutput } from '../transaction.js';
import { parseTransaction, serializeTransaction } from '../transaction.js';
import { concat, writeU32LE } from '../writer.js';

export function encodeHeight(height: number): Uint8Array {
  if (!Number.isSafeInteger(height) || height < 0) throw new RangeError('Invalid block height');
  // Traps 1 and 4: CScript uses OP_0/OP_1..16; height also makes coinbase txids unique.
  if (height === 0) return new Uint8Array([0]);
  if (height <= 16) return new Uint8Array([0x50 + height]);
  const bytes: number[] = [];
  let value = BigInt(height);
  while (value > 0n) { bytes.push(Number(value & 255n)); value >>= 8n; }
  if (bytes.at(-1)! & 0x80) bytes.push(0);
  return new Uint8Array([bytes.length, ...bytes]);
}

export function isNullOutpoint(input: TxInput): boolean {
  return input.vout === 0xffffffff && input.prevTxid.length === 32 && input.prevTxid.every(b => b === 0);
}

export function isCoinbase(tx: Transaction): boolean {
  return tx.inputs.length === 1 && isNullOutpoint(tx.inputs[0]!);
}

export type CoinbaseOptions = Readonly<{
  height: number; value: bigint; payoutScript: Uint8Array; extraNonce: number;
  witnessCommitment?: Uint8Array; extraOutputs?: readonly TxOutput[];
}>;

export function buildCoinbase(options: CoinbaseOptions): Transaction {
  const { height, value, payoutScript, extraNonce, witnessCommitment } = options;
  if (witnessCommitment && witnessCommitment.length !== 32) {
    throw new RangeError('Commitment must be 32 bytes');
  }
  const commitment = witnessCommitment ? [{ value: 0n,
    scriptPubKey: concat(new Uint8Array([0x6a, 0x24, 0xaa, 0x21, 0xa9, 0xed]), witnessCommitment) }] : [];
  const tx: Transaction = {
    version: 2, locktime: 0,
    inputs: [{ prevTxid: new Uint8Array(32), vout: 0xffffffff, sequence: 0xffffffff,
      scriptSig: concat(encodeHeight(height), new Uint8Array([4]), writeU32LE(extraNonce)),
      witness: witnessCommitment ? [new Uint8Array(32)] : [] }],
    outputs: [{ value, scriptPubKey: payoutScript }, ...(options.extraOutputs ?? []), ...commitment],
  };
  return parseTransaction(serializeTransaction(tx)).tx;
}
