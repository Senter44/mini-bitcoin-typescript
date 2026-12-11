import { expect, it } from 'vitest';
import { hexToBytes, bytesToHex } from '../src/bytes.js';
import { parseTransaction } from '../src/transaction.js';
import { taprootSighash, taprootSigMsg } from '../src/sighash.js';
import { spent, spending } from './taproot-fixtures.js';

const tx1 = '02000000014bf5122f344554c53bde2ebb8cd2b7e3d1600ad631c385a5d7cce23c7785459a' +
  '0100000000ffffffff0122ddf505000000001600146db658d6042b8be51cae019bdb2342ec0d84216500000000';
const tx2 = '0200000001dbc1b4c900ffe48d575b5da5c638040125f65db0fe3e24494b76ea986457d986' +
  '0200000000ffffffff011edcf505000000001600146db658d6042b8be51cae019bdb2342ec0d84216500000000';
const coin = { value: 100000000n,
  scriptPubKey: hexToBytes('512042c40be92a2723baaf678e6050658cc5def6008da4eea959da97f2714d468bf5') };
const leafHash = hexToBytes('d05c4ef17dc8280a4bc456e556d85dbd504386cd92929f318e7460b007cccc94');

it.each([
  [tx1, 0, {}, 'da2a4276abc52acd48c4d02ad4948cdec3e7f2f869d85cc716d94532becca746'],
  [tx1, 0, { annex: hexToBytes('50aa') }, '249b76e4985acd63725178db3aef99bc8c06cad88098f937e82c181d0d4b2d8e'],
  [tx1, 0x83, {}, '28c8a6c8d3f8840a9017cc02733f39c8303f7d3bb5e2dcf7eac8a5673d6277b0'],
  [tx2, 0, { leafHash }, '06b43017980ef8ff061f1cea98878ad4e1f5f7c270f63dba58d7542e5281dac5'],
] as const)('matches the independently calculated digest %s / %i', (raw, type, options, expected) => {
  expect(bytesToHex(taprootSighash(parseTransaction(hexToBytes(raw)).tx, 0, [coin], type, options)))
    .toBe(expected);
});

it('rejects all undefined hash types, SINGLE without output, invalid indices and incomplete coins', () => {
  const tx = parseTransaction(hexToBytes(tx1)).tx;
  for (let type = 0; type < 256; type++) {
    if ([0, 1, 2, 3, 0x81, 0x82, 0x83].includes(type)) continue;
    expect(() => taprootSigMsg(tx, 0, [coin], type)).toThrow(RangeError);
  }
  for (const index of [-1, 0.5, 1, NaN]) {
    expect(() => taprootSighash(tx, index, [coin])).toThrow(RangeError);
  }
  for (const type of [3, 0x83]) {
    expect(() => taprootSighash({ ...tx, outputs: [] }, 0, [coin], type)).toThrow(/SINGLE/);
  }
  expect(() => taprootSighash(tx, 0, [])).toThrow(/every spent output/);
  expect(() => taprootSighash(tx, 0, [coin], 0, { leafHash: new Uint8Array(31) })).toThrow(/Leaf/);
});

it('commits to every amount and script except with ANYONECANPAY', () => {
  const tx = parseTransaction(hexToBytes(spending.rawUnsignedTx)).tx;
  const wrongAmount = spent.map((o, i) => ({ ...o, value: o.value + (i === 5 ? 1n : 0n) }));
  const wrongScript = spent.map((o, i) => i === 5 ? { ...o, scriptPubKey: new Uint8Array(34) } : o);
  for (const row of spending.inputSpending) {
    for (const wrong of [wrongAmount, wrongScript]) {
      const unchanged = bytesToHex(taprootSighash(tx, row.txinIndex, wrong, row.hashType)) === row.sigHash;
      expect(unchanged).toBe((row.hashType & 0x80) !== 0);
    }
  }
});
