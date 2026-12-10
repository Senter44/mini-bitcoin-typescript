import { bytesToHex } from './bytes.js';
import { hash256 } from './hash.js';
import { readBytes, readCount, readU32LE, readU64LE } from './reader.js';
import { concat, writeCompactSize, writeU32LE, writeU64LE } from './writer.js';

export type TxInput = Readonly<{
  /** Internal hash order, NOT the reversed display txid. */
  prevTxid: Uint8Array; vout: number; scriptSig: Uint8Array; sequence: number;
}>;
export type TxOutput = Readonly<{ value: bigint; scriptPubKey: Uint8Array }>;
export type Transaction = Readonly<{
  version: number; inputs: readonly TxInput[]; outputs: readonly TxOutput[]; locktime: number;
}>;

function readScript(bytes: Uint8Array, offset: number) {
  const length = readCount(bytes, offset);
  return readBytes(bytes, length.value, length.next);
}

function parseInput(bytes: Uint8Array, offset: number) {
  const prev = readBytes(bytes, 32, offset);
  const vout = readU32LE(bytes, prev.next);
  const script = readScript(bytes, vout.next);
  const sequence = readU32LE(bytes, script.next);
  // Typed arrays cannot be frozen: getters provide defensive copies instead.
  const value: TxInput = Object.freeze({
    get prevTxid() { return prev.value.slice(); }, vout: vout.value,
    get scriptSig() { return script.value.slice(); }, sequence: sequence.value,
  });
  return { value, next: sequence.next };
}

function parseOutput(bytes: Uint8Array, offset: number) {
  const amount = readU64LE(bytes, offset);
  const script = readScript(bytes, amount.next);
  const value: TxOutput = Object.freeze({
    value: amount.value, get scriptPubKey() { return script.value.slice(); },
  });
  return { value, next: script.next };
}

/** Parse one legacy transaction; next permits reading transactions inside a block. */
export function parseTransaction(bytes: Uint8Array, offset = 0): Readonly<{ tx: Transaction; next: number }> {
  const version = readU32LE(bytes, offset);
  if (bytes[version.next] === 0 && bytes[version.next + 1] === 1) {
    throw new Error('SegWit not supported yet');
  }
  const inputCount = readCount(bytes, version.next, 41);
  const inputs: TxInput[] = [];
  let next = inputCount.next;
  for (let i = 0; i < inputCount.value; i++) {
    const input = parseInput(bytes, next); inputs.push(input.value); next = input.next;
  }
  const outputCount = readCount(bytes, next, 9);
  const outputs: TxOutput[] = [];
  next = outputCount.next;
  for (let i = 0; i < outputCount.value; i++) {
    const output = parseOutput(bytes, next); outputs.push(output.value); next = output.next;
  }
  const locktime = readU32LE(bytes, next);
  const tx = Object.freeze({
    version: version.value | 0, inputs: Object.freeze(inputs),
    outputs: Object.freeze(outputs), locktime: locktime.value,
  });
  return { tx, next: locktime.next };
}

function serializeInput(input: TxInput): Uint8Array {
  const prev = input.prevTxid;
  const script = input.scriptSig;
  if (prev.length !== 32) throw new RangeError('Outpoint txid must be 32 bytes');
  return concat(prev, writeU32LE(input.vout), writeCompactSize(BigInt(script.length)), script, writeU32LE(input.sequence));
}

function serializeOutput(output: TxOutput): Uint8Array {
  const script = output.scriptPubKey;
  return concat(writeU64LE(output.value), writeCompactSize(BigInt(script.length)), script);
}

export function serializeTransaction(tx: Transaction): Uint8Array {
  if (!Number.isInteger(tx.version) || tx.version < -0x80000000 || tx.version > 0x7fffffff) {
    throw new RangeError('Transaction version must be int32');
  }
  const parts = [writeU32LE(tx.version >>> 0), writeCompactSize(BigInt(tx.inputs.length))];
  for (const input of tx.inputs) parts.push(serializeInput(input));
  parts.push(writeCompactSize(BigInt(tx.outputs.length)));
  for (const output of tx.outputs) parts.push(serializeOutput(output));
  parts.push(writeU32LE(tx.locktime));
  // Avoid argument-count limits for large transactions.
  return concatParts(parts);
}

function concatParts(parts: readonly Uint8Array[]): Uint8Array {
  const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let next = 0;
  for (const part of parts) { bytes.set(part, next); next += part.length; }
  return bytes;
}

export function txid(tx: Transaction): string {
  // Only display hashes are reversed; outpoints and merkle leaves use raw digest bytes.
  return bytesToHex(hash256(serializeTransaction(tx)).reverse());
}
