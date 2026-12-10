import { hash256 } from './hash.js';
import { parseScript } from './script.js';
import { serializeWithoutWitness } from './transaction.js';
import type { Transaction } from './transaction.js';
import { concat, writeU32LE, writeU64LE, writeCompactSize } from './writer.js';

export const SIGHASH_ALL = 0x01;

export function legacySighash(
  tx: Transaction, inputIndex: number, scriptCode: Uint8Array, hashType: number,
): Uint8Array {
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
  // Legacy inputs in a mixed SegWit transaction must NEVER include witnesses in their sighash.
  return hash256(concat(serializeWithoutWitness({ ...tx, inputs }), writeU32LE(hashType)));
}

const ZERO = new Uint8Array(32);
const outpoint = (i: Transaction['inputs'][number]) => concat(i.prevTxid, writeU32LE(i.vout));
const outputBytes = (o: Transaction['outputs'][number]) =>
  concat(writeU64LE(o.value), writeCompactSize(BigInt(o.scriptPubKey.length)), o.scriptPubKey);

function hashParts(parts: readonly Uint8Array[]): Uint8Array {
  const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.length; }
  return hash256(bytes);
}

/** scriptCode is already sliced after the last executed separator, with no length prefix. */
export function segwitSighash(
  tx: Transaction, inputIndex: number, scriptCode: Uint8Array, amount: bigint, hashType: number,
): Uint8Array {
  if (![1, 2, 3, 0x81, 0x82, 0x83].includes(hashType)) throw new RangeError('Unsupported witness hash type');
  if (!Number.isInteger(inputIndex) || inputIndex < 0 || inputIndex >= tx.inputs.length) {
    throw new RangeError('Invalid input index');
  }
  const base = hashType & 0x1f;
  const anyone = (hashType & 0x80) !== 0;
  const prevouts = anyone ? ZERO : hashParts(tx.inputs.map(outpoint));
  const sequences = anyone || base !== 1 ? ZERO : hashParts(tx.inputs.map(i => writeU32LE(i.sequence)));
  // SINGLE beyond the output list uses zero hashOutputs, not the legacy "return 1" quirk.
  const outputs = base === 1 ? hashParts(tx.outputs.map(outputBytes))
    : base === 3 && inputIndex < tx.outputs.length ? hashParts([outputBytes(tx.outputs[inputIndex]!)]) : ZERO;
  const input = tx.inputs[inputIndex]!;
  // Outpoints stay in internal order. Amount is 8-byte LE; hash type is 4-byte LE.
  // Unlike legacy, BIP 143 commits to the value of the output being spent.
  return hash256(concat(writeU32LE(tx.version >>> 0), prevouts, sequences, outpoint(input),
    writeCompactSize(BigInt(scriptCode.length)), scriptCode, writeU64LE(amount), writeU32LE(input.sequence),
    outputs, writeU32LE(tx.locktime), writeU32LE(hashType)));
}
