import { hash256, sha256 } from './hash.js';
import { taggedHash } from './schnorr.js';
import { findAndDelete } from './interpreter/script-code.js';
import { serializeWithoutWitness } from './transaction.js';
import type { Transaction, TxOutput } from './transaction.js';
import { concat, writeU32LE, writeU64LE, writeCompactSize } from './writer.js';

export const SIGHASH_ALL = 0x01;

export function legacySighash(
  tx: Transaction, inputIndex: number, scriptCode: Uint8Array, hashType: number,
): Uint8Array {
  if (!Number.isInteger(inputIndex) || inputIndex < 0 || inputIndex >= tx.inputs.length) {
    throw new RangeError('Invalid input index');
  }
  const base = hashType & 0x1f;
  // The historic SINGLE bug returns one in internal byte order without hashing anything.
  if (base === 3 && inputIndex >= tx.outputs.length) return new Uint8Array([1, ...new Uint8Array(31)]);
  const code = findAndDelete(scriptCode, new Uint8Array([0xab])).script;
  const inputs = tx.inputs.map((input, i) => ({
    ...input, scriptSig: i === inputIndex ? code : new Uint8Array(),
    sequence: i !== inputIndex && (base === 2 || base === 3) ? 0 : input.sequence,
  }));
  const outputs = base === 2 ? [] : base === 3 ? tx.outputs.slice(0, inputIndex + 1).map((o, i) =>
    i === inputIndex ? o : { value: 0xffffffffffffffffn, scriptPubKey: new Uint8Array() }) : tx.outputs;
  // Legacy inputs in a mixed SegWit transaction must NEVER include witnesses in their sighash.
  return hash256(concat(serializeWithoutWitness({ ...tx, outputs,
    inputs: hashType & 128 ? [inputs[inputIndex]!] : inputs }), writeU32LE(hashType >>> 0)));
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
  if (!Number.isInteger(inputIndex) || inputIndex < 0 || inputIndex >= tx.inputs.length) {
    throw new RangeError('Invalid input index');
  }
  const base = hashType & 0x1f;
  const anyone = (hashType & 0x80) !== 0;
  const prevouts = anyone ? ZERO : hashParts(tx.inputs.map(outpoint));
  const sequences = anyone || base === 2 || base === 3
    ? ZERO : hashParts(tx.inputs.map(i => writeU32LE(i.sequence)));
  // SINGLE beyond the output list uses zero hashOutputs, not the legacy "return 1" quirk.
  const outputs = base !== 2 && base !== 3 ? hashParts(tx.outputs.map(outputBytes))
    : base === 3 && inputIndex < tx.outputs.length ? hashParts([outputBytes(tx.outputs[inputIndex]!)]) : ZERO;
  const input = tx.inputs[inputIndex]!;
  // Outpoints stay in internal order. Amount is 8-byte LE; hash type is 4-byte LE.
  // Unlike legacy, BIP 143 commits to the value of the output being spent.
  return hash256(concat(writeU32LE(tx.version >>> 0), prevouts, sequences, outpoint(input),
    writeCompactSize(BigInt(scriptCode.length)), scriptCode, writeU64LE(amount), writeU32LE(input.sequence),
    outputs, writeU32LE(tx.locktime), writeU32LE(hashType >>> 0)));
}

export type TaprootSigOptions = Readonly<{
  annex?: Uint8Array; leafHash?: Uint8Array; codeSeparatorPosition?: number;
}>;
const sizedScript = (script: Uint8Array) => concat(writeCompactSize(BigInt(script.length)), script);

function taprootArguments(
  tx: Transaction, index: number, prevouts: readonly TxOutput[], hashType: number, options: TaprootSigOptions,
): void {
  if (![0, 1, 2, 3, 0x81, 0x82, 0x83].includes(hashType)) throw new RangeError('Invalid Taproot hash type');
  if (!Number.isInteger(index) || index < 0 || index >= tx.inputs.length) {
    throw new RangeError('Invalid input index');
  }
  if (prevouts.length !== tx.inputs.length) throw new RangeError('Taproot needs every spent output');
  // Unlike legacy and BIP 143, SINGLE with no matching output is an error.
  if ((hashType & 3) === 3 && index >= tx.outputs.length) throw new RangeError('SINGLE needs an output');
  if (options.leafHash !== undefined && options.leafHash.length !== 32) {
    throw new RangeError('Leaf hash must be 32 bytes');
  }
}

/** BIP 341 SigMsg, INCLUDING epoch 0, matching the published wallet vectors. */
export function taprootSigMsg(
  tx: Transaction, index: number, prevouts: readonly TxOutput[], hashType = 0,
  options: TaprootSigOptions = {},
): Uint8Array {
  taprootArguments(tx, index, prevouts, hashType, options);
  const base = hashType === 0 ? 1 : hashType & 3;
  const anyone = (hashType & 0x80) !== 0;
  const parts = [new Uint8Array([0, hashType]), writeU32LE(tx.version >>> 0), writeU32LE(tx.locktime)];
  // Every aggregate is SINGLE SHA-256, including each script's CompactSize length.
  if (!anyone) parts.push(sha256(concat(...tx.inputs.map(outpoint))),
    sha256(concat(...prevouts.map(o => writeU64LE(o.value)))),
    sha256(concat(...prevouts.map(o => sizedScript(o.scriptPubKey)))),
    sha256(concat(...tx.inputs.map(i => writeU32LE(i.sequence)))));
  if (base === 1) parts.push(sha256(concat(...tx.outputs.map(outputBytes))));
  const { annex, leafHash } = options;
  parts.push(new Uint8Array([2 * Number(leafHash !== undefined) + Number(annex !== undefined)]));
  const input = tx.inputs[index]!;
  const coin = prevouts[index]!;
  if (anyone) parts.push(outpoint(input), writeU64LE(coin.value),
    sizedScript(coin.scriptPubKey), writeU32LE(input.sequence));
  else parts.push(writeU32LE(index));
  if (annex !== undefined) parts.push(sha256(sizedScript(annex)));
  if (base === 3) parts.push(sha256(outputBytes(tx.outputs[index]!)));
  // Tapscript commits to opcode index, not byte offset; default means no executed separator.
  if (leafHash !== undefined) parts.push(leafHash, new Uint8Array([0]),
    writeU32LE(options.codeSeparatorPosition ?? 0xffffffff));
  return concat(...parts);
}

export function taprootSighash(
  tx: Transaction, index: number, prevouts: readonly TxOutput[], hashType = 0,
  options: TaprootSigOptions = {},
): Uint8Array {
  return taggedHash('TapSighash', taprootSigMsg(tx, index, prevouts, hashType, options));
}
