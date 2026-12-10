import { readFileSync } from 'node:fs';
import { hexToBytes, parseTransaction } from '../src/index.js';

export type Spend = Readonly<{
  label: string; txid: string; rawHex: string; size: number; weight: number;
  inputs: readonly Readonly<{
    index: number; prevTxid: string; prevVout: number; prevType: string; value: number;
  }>[];
}>;
type BlockFixture = Readonly<{
  height: number; hash: string; merkleRoot: string; size: number; weight: number; rawHex: string;
  txs: readonly Readonly<{ txid: string; size: number; weight: number }>[];
}>;
type Example = Readonly<{
  section: string; unsignedTx: string; signedTx: string;
  cases: readonly Readonly<{
    outpoint: string; scriptCodeWithLength: string; amountLE: string; hashTypeLE: string; sigHash: string;
  }>[];
}>;
const raw = readFileSync(new URL('./fixtures/segwit.json', import.meta.url), 'utf8');
export const fixture = JSON.parse(raw) as {
  blocks: readonly BlockFixture[]; spends: readonly Spend[];
  prevTxs: Readonly<Record<string, string>>; bip143: readonly Example[];
};
export const parse = (hex: string) => parseTransaction(hexToBytes(hex)).tx;
export function sample(type: string) {
  const spend = fixture.spends.find(s => s.inputs.some(i => i.prevType === type))!;
  const input = spend.inputs.find(i => i.prevType === type)!;
  const tx = parse(spend.rawHex);
  const prev = parse(fixture.prevTxs[input.prevTxid]!);
  return { tx, prev, index: input.index, prevout: prev.outputs[input.prevVout]! };
}
