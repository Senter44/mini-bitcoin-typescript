import { bytesToHex } from './bytes.js';
import { hash256 } from './hash.js';
import { readBytes, readCount, readU32LE, readU64LE } from './reader.js';
import { concat, writeCompactSize, writeU32LE, writeU64LE } from './writer.js';

export type TxInput = Readonly<{
  /** Internal hash order, NOT the reversed display txid. */
  prevTxid: Uint8Array; vout: number; scriptSig: Uint8Array; sequence: number;
  witness: readonly Uint8Array[];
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
    witness: Object.freeze([]),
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

function readWitness(bytes: Uint8Array, offset: number, input: TxInput) {
  const count = readCount(bytes, offset);
  const items: Uint8Array[] = [];
  let next = count.next;
  for (let i = 0; i < count.value; i++) {
    const item = readScript(bytes, next);
    items.push(item.value); next = item.next;
  }
  const prev = input.prevTxid;
  const script = input.scriptSig;
  const value: TxInput = Object.freeze({
    ...input, get prevTxid() { return prev.slice(); }, get scriptSig() { return script.slice(); },
    get witness() { return Object.freeze(items.map(item => item.slice())); },
  });
  return { value, next };
}

/** Parse one transaction; next permits reading transactions inside a block. */
export function parseTransaction(bytes: Uint8Array, offset = 0): Readonly<{ tx: Transaction; next: number }> {
  const version = readU32LE(bytes, offset);
  const witness = bytes[version.next] === 0;
  if (witness && bytes[version.next + 1] !== 1) {
    throw new Error('Invalid witness flag: expected 0x01');
  }
  const inputCount = readCount(bytes, version.next + (witness ? 2 : 0), 41);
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
  if (witness) {
    for (let i = 0; i < inputs.length; i++) {
      const result = readWitness(bytes, next, inputs[i]!);
      inputs[i] = result.value; next = result.next;
    }
    if (inputs.every(input => input.witness.length === 0)) {
      throw new Error('Superfluous witness record');
    }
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
  return concat(prev, writeU32LE(input.vout), writeCompactSize(BigInt(script.length)),
    script, writeU32LE(input.sequence));
}

function serializeOutput(output: TxOutput): Uint8Array {
  const script = output.scriptPubKey;
  return concat(writeU64LE(output.value), writeCompactSize(BigInt(script.length)), script);
}

function serialize(tx: Transaction, witness: boolean): Uint8Array {
  if (!Number.isInteger(tx.version) || tx.version < -0x80000000 || tx.version > 0x7fffffff) {
    throw new RangeError('Transaction version must be int32');
  }
  const parts = [writeU32LE(tx.version >>> 0)];
  if (witness) parts.push(new Uint8Array([0, 1]));
  parts.push(writeCompactSize(BigInt(tx.inputs.length)));
  for (const input of tx.inputs) parts.push(serializeInput(input));
  parts.push(writeCompactSize(BigInt(tx.outputs.length)));
  for (const output of tx.outputs) parts.push(serializeOutput(output));
  if (witness) {
    for (const input of tx.inputs) {
      parts.push(writeCompactSize(BigInt(input.witness.length)));
      for (const item of input.witness) parts.push(writeCompactSize(BigInt(item.length)), item);
    }
  }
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
  // Witness changes cannot change the txid. Block merkle leaves use this stripped form too.
  return bytesToHex(hash256(serializeWithoutWitness(tx)).reverse());
}

export function serializeWithoutWitness(tx: Transaction): Uint8Array { return serialize(tx, false); }

export function serializeTransaction(tx: Transaction): Uint8Array {
  return serialize(tx, tx.inputs.some(input => input.witness.length > 0));
}

export function wtxid(tx: Transaction): string {
  return bytesToHex(hash256(serializeTransaction(tx)).reverse());
}

export function weight(tx: Transaction): number {
  return serializeWithoutWitness(tx).length * 3 + serializeTransaction(tx).length;
}

export function vsize(tx: Transaction): number { return Math.ceil(weight(tx) / 4); }
