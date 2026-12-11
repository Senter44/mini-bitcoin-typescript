import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { bytesToHex, hexToBytes } from '../src/bytes.js';
import { parseBlock } from '../src/block.js';
import { parseTransaction } from '../src/transaction.js';
import { parseScript } from '../src/script.js';
import {
  checkLockTimeVerify, checkSequenceVerify, decodeScriptNumber, scriptNumberPush,
  isFinalTx, sequenceLocks, sequenceLocksPass,
} from '../src/timelock.js';
import { fixture as segwit } from './segwit-fixtures.js';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/timelocks.json', import.meta.url), 'utf8')) as {
  coreVectors: { op: string; operand: string; input: number; tx: string; expect: string; source: string }[];
};
const base = parseTransaction(hexToBytes(fixture.coreVectors[0]!.tx)).tx;
const tx = (locktime: number, sequence = 0xfffffffe, version = 2) =>
  ({ ...base, locktime, version, inputs: [{ ...base.inputs[0]!, sequence }] });

it.each(fixture.coreVectors)('matches Core $source: $op $operand', row => {
  const check = row.op === 'CLTV' ? checkLockTimeVerify : checkSequenceVerify;
  const run = () => check(BigInt(row.operand), parseTransaction(hexToBytes(row.tx)).tx, row.input);
  if (row.expect === 'ok') expect(run).not.toThrow();
  else expect(run).toThrow(new Error(row.expect));
});

it.each([-1n, 0n, 1n, 6n, 16n, 17n, 125n, 127n, 128n, 255n, 256n, 65535n,
  2n ** 31n, 2n ** 32n, 2n ** 39n - 1n, -128n, -255n])('round trips minimal number %s', n => {
  const op = parseScript(scriptNumberPush(n))[0]!;
  const value = op.kind === 'push' ? decodeScriptNumber(op.data)
    : op.opcode === 0 ? 0n : op.opcode === 0x4f ? -1n : BigInt(op.opcode - 0x50);
  expect(value).toBe(n);
});

it('uses sign magnitude, minimal opcodes and five-byte operands', () => {
  expect([6n, 125n, 128n, -1n].map(n => bytesToHex(scriptNumberPush(n))))
    .toEqual(['56', '017d', '028000', '4f']);
  expect(decodeScriptNumber(new Uint8Array())).toBe(0n);
  expect(decodeScriptNumber(hexToBytes('80'))).toBe(0n);
  expect(() => decodeScriptNumber(new Uint8Array(6))).toThrow(RangeError);
  expect(() => decodeScriptNumber(new Uint8Array(5), 4)).toThrow(RangeError);
  expect(bytesToHex(scriptNumberPush(-17n))).toBe('0191');
  expect(() => scriptNumberPush(1n << 600n)).toThrow(RangeError);
});

it('uses strict absolute boundaries and ignores locks only when every input is final', () => {
  expect(isFinalTx(tx(0), 0, 0)).toBe(true);
  expect(isFinalTx(tx(107), 107, 999999999)).toBe(false);
  expect(isFinalTx(tx(106), 107, 0)).toBe(true);
  expect(isFinalTx(tx(500000000), 999999999, 500000000)).toBe(false);
  expect(isFinalTx(tx(500000000), 1, 500000001)).toBe(true);
  expect(isFinalTx(tx(499999999), 500000000, 0)).toBe(true);
  expect(isFinalTx(tx(999999999, 0xffffffff), 1, 0)).toBe(true);
  expect(isFinalTx({ ...tx(107), inputs: [...tx(107).inputs, ...tx(107, 0xffffffff).inputs] }, 1, 0))
    .toBe(false);
});

it('calculates height, time, unsigned version, disable and multi-input sequence locks', () => {
  const locks = sequenceLocks(tx(0, 6), [116], () => 0);
  expect(locks).toEqual({ minHeight: 121, minTime: -1 });
  expect(sequenceLocksPass(locks, 121, 0)).toBe(false);
  expect(sequenceLocksPass(locks, 122, 0)).toBe(true);
  const calls: number[] = [];
  const timed = sequenceLocks(tx(0, 0x00400002), [116], h => { calls.push(h); return 10000; });
  expect(calls).toEqual([115]);
  expect(timed).toEqual({ minHeight: -1, minTime: 11023 });
  expect(sequenceLocksPass(timed, 117, 11023)).toBe(false);
  expect(sequenceLocksPass(timed, 117, 11024)).toBe(true);
  for (const t of [tx(0, 6, 1), tx(0, 0x80000006)]) {
    expect(sequenceLocks(t, [116], () => 0)).toEqual({ minHeight: -1, minTime: -1 });
  }
  expect(sequenceLocks(tx(0, 6, -1), [116], () => 0)).toEqual(locks);
  const multi = { ...tx(0), inputs: [...tx(0, 6).inputs, ...tx(0, 0x10009).inputs] };
  expect(sequenceLocks(multi, [116, 120], () => 0)).toEqual({ minHeight: 128, minTime: -1 });
  sequenceLocks(tx(0, 0x00400000), [0], h => { expect(h).toBe(0); return 0; });
});

it('takes independent maxima for mixed relative locks and checks CLTV on its own input', () => {
  const mixed = { ...tx(0), inputs: [...tx(0, 6).inputs, ...tx(0, 0x00400002).inputs,
    ...tx(0, 0x00400001).inputs] };
  const locks = sequenceLocks(mixed, [116, 110, 100], h => h * 600);
  expect(locks).toEqual({ minHeight: 121, minTime: 109 * 600 + 1023 });
  expect(sequenceLocksPass(locks, 122, locks.minTime)).toBe(false);
  expect(sequenceLocksPass(locks, 121, locks.minTime + 1)).toBe(false);
  expect(sequenceLocksPass(locks, 122, locks.minTime + 1)).toBe(true);
  const two = { ...tx(125), inputs: [...tx(125).inputs, ...tx(125, 0xffffffff).inputs] };
  expect(() => checkLockTimeVerify(125n, two, 0)).not.toThrow();
  expect(() => checkLockTimeVerify(125n, two, 1)).toThrow('Locktime requirement not satisfied');
});

it('checks all 29 real transactions, seven enforced and four ignored locks', () => {
  let total = 0; let enforced = 0; let ignored = 0;
  for (const row of segwit.blocks) for (const t of parseBlock(hexToBytes(row.rawHex)).transactions) {
    total++;
    expect(isFinalTx(t, row.height, 0)).toBe(true);
    if (!t.locktime) continue;
    if (t.inputs.every(i => i.sequence === 0xffffffff)) {
      ignored++; expect(isFinalTx(t, 1, 0)).toBe(true);
    } else { enforced++; expect(isFinalTx(t, t.locktime, 0)).toBe(false); }
  }
  expect([total, enforced, ignored]).toEqual([29, 7, 4]);
});
