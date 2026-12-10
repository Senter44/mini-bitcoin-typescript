import { hash256 } from './hash.js';
import { parseScript } from './script.js';
import { serializeTransaction } from './transaction.js';
import type { Transaction } from './transaction.js';
import { concat, writeU32LE } from './writer.js';

export const SIGHASH_ALL = 0x01;

export function legacySighash(tx: Transaction, inputIndex: number, scriptCode: Uint8Array, hashType: number): Uint8Array {
  if (hashType !== SIGHASH_ALL) throw new RangeError('Only SIGHASH_ALL (0x01) is supported');
  if (!Number.isInteger(inputIndex) || inputIndex < 0 || inputIndex >= tx.inputs.length) {
    throw new RangeError('Invalid input index');
  }
  // A 0xab inside pushed data is NOT an OP_CODESEPARATOR instruction.
  if (parseScript(scriptCode).some((op) => op.kind === 'opcode' && op.opcode === 0xab)) {
    throw new Error('OP_CODESEPARATOR not supported');
  }
  const inputs = tx.inputs.map((input, i) => ({
    ...input, scriptSig: i === inputIndex ? scriptCode : new Uint8Array(),
  }));
  return hash256(concat(serializeTransaction({ ...tx, inputs }), writeU32LE(hashType)));
}
