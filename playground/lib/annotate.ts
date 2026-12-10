import {
  parseTransaction,
  parseHeader,
  parseScript,
  readCompactSize,
  bytesToHex,
  isP2PKH,
  isP2PK,
  parseMultisig,
} from '../../src/index.js';
import { opcodeName } from './opcodes.js';
import { btc, displayHex, plural } from './format.js';
import { scriptAddressLabel } from './addresses.js';
import type { TxInput, TxOutput } from '../../src/index.js';

export type Segment = Readonly<{
  start: number;
  end: number;
  field: string;
  label: string;
  detail: string;
}>;

type Add = (width: number, field: string, label: string, detail: string) => void;

function pushMeaning(data: Uint8Array): string {
  if (data[0] === 0x30) {
    return `DER signature + hash type 0x${data.at(-1)!.toString(16).padStart(2, '0')}`;
  }

  if (data.length === 65 && data[0] === 4)
    return 'uncompressed public key';

  if (data.length === 33 && (data[0] === 2 || data[0] === 3))
    return 'compressed public key';

  return bytesToHex(data);
}

function scriptDetail(bytes: Uint8Array): string {
  const p2pkh = isP2PKH(bytes);
  const p2pk = isP2PK(bytes);
  const template = p2pkh ? 'P2PKH (pay to public key hash)' : p2pk ? 'P2PK (pay to public key)' : '';

  const parts = parseScript(bytes).map(op => {
    if (op.kind === 'opcode')
      return opcodeName(op.opcode);

    const meaning = p2pkh || p2pk
      ? `${bytesToHex(op.data)} (${p2pkh ? 'public key hash' : 'public key'})`
      : pushMeaning(op.data);
    return `push ${op.data.length} ${plural(op.data.length, 'byte')}: ${meaning}`;
  });

  return template ? `${template}: ${parts.join(' ')}` : parts.join('; ');
}

function inputFields(
  input: TxInput,
  index: number,
  add: Add,
  compact: (field: string, label: string) => void,
): void {
  const prefix = `Input ${index}`;
  add(32, 'previous-txid', `${prefix}: previous txid`, displayHex(input.prevTxid, true));
  add(4, 'vout', `${prefix}: vout`, `spends output ${input.vout}`);
  compact('script-length', `${prefix}: script length`);
  add(input.scriptSig.length, 'scriptSig', `${prefix}: scriptSig`, scriptDetail(input.scriptSig));
  add(4, 'sequence', `${prefix}: sequence`, `0x${input.sequence.toString(16).padStart(8, '0')}`);
}

function outputFields(
  output: TxOutput,
  index: number,
  add: Add,
  compact: (field: string, label: string) => void,
): void {
  add(8, 'value', `Output ${index}: value`, btc(output.value));
  compact('script-length', `Output ${index}: script length`);

  add(
    output.scriptPubKey.length,
    'scriptPubKey',
    `Output ${index}: scriptPubKey`,
    `${scriptDetail(output.scriptPubKey)} · ${scriptAddressLabel(output.scriptPubKey)}`
  );
}

function witnessFields(input: TxInput, index: number, add: Add,
  compact: (field: string, label: string) => void): void {
  compact('witness-count', `Input ${index}: witness count`);
  input.witness.forEach((item, n) => {
    compact('witness-length', `Input ${index}: witness item ${n} length`);
    let detail = item.length === 0 ? 'empty CHECKMULTISIG dummy' : pushMeaning(item);
    if (n === input.witness.length - 1 && item.at(-1) === 0xae) {
      const multi = parseMultisig(item);
      if (multi) detail = `witnessScript: ${multi.m}-of-${multi.keys.length} multisig; ${scriptDetail(item)}`;
    }
    add(item.length, 'witness-item', `Input ${index}: witness item ${n}`, detail);
  });
}

/** The core parser owns validation and decoding; this layer only tracks wire field boundaries. */
export function annotateTransaction(bytes: Uint8Array): readonly Segment[] {
  const {
    tx,
    next
  } = parseTransaction(bytes);

  if (next !== bytes.length)
    throw new RangeError('Trailing transaction bytes');

  const segments: Segment[] = [];
  let offset = 0;

  const add: Add = (width, field, label, detail) => {
    segments.push(Object.freeze({
      start: offset,
      end: offset + width,
      field,
      label,
      detail
    }));

    offset += width;
  };

  const compact = (field: string, label: string): void => {
    const value = readCompactSize(bytes, offset);
    add(value.next - offset, field, label, value.value.toString());
  };

  add(4, 'version', 'Version', String(tx.version));
  const witness = tx.inputs.some(input => input.witness.length > 0);
  if (witness) {
    add(1, 'marker', 'SegWit marker', '0x00: witness serialization');
    add(1, 'flag', 'SegWit flag', '0x01: witness data follows outputs');
  }
  compact('input-count', 'Input count');
  tx.inputs.forEach((input, index) => inputFields(input, index, add, compact));
  compact('output-count', 'Output count');
  tx.outputs.forEach((output, index) => outputFields(output, index, add, compact));
  if (witness) tx.inputs.forEach((input, index) => witnessFields(input, index, add, compact));
  add(4, 'locktime', 'Locktime', tx.locktime === 0 ? '0: no locktime' : String(tx.locktime));
  return Object.freeze(segments);
}

export function annotateHeader(bytes: Uint8Array): readonly Segment[] {
  const {
    header,
    next
  } = parseHeader(bytes);

  if (next !== bytes.length)
    throw new RangeError('Expected exactly 80 header bytes');

  const fields = [
    [0, 4, 'version', 'Version', String(header.version)],
    [4, 36, 'previous-block', 'Previous block hash', displayHex(header.previousBlockHash, true)],
    [36, 68, 'merkle-root', 'Merkle root', displayHex(header.merkleRoot, true)],
    [68, 72, 'timestamp', 'UTC time', new Date(header.timestamp * 1000).toISOString()],
    [72, 76, 'bits', 'Compact target bits', `0x${header.bits.toString(16).padStart(8, '0')}`],
    [76, 80, 'nonce', 'Nonce', String(header.nonce)]
  ] as const;

  return Object.freeze(fields.map(([start, end, field, label, detail]) => Object.freeze({
    start,
    end,
    field,
    label,
    detail
  })));
}
