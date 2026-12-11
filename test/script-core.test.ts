import { expect, it } from 'vitest';
import { bytesToHex, hexToBytes } from '../src/bytes.js';
import { legacySighash } from '../src/sighash.js';
import { parseTransaction } from '../src/transaction.js';
import { verifyScript } from '../src/interpreter/verify.js';
import { FLAGS } from '../src/interpreter/flags.js';
import { coreRows, coreCase, hashRows } from './script-fixtures.js';

it.each(coreRows)('Core script row $i: exact error and 16 seeded flag variations', ({ row, i }) => {
  const c = coreCase(row);
  const run = (flags: number) => verifyScript(c.scriptSig, c.scriptPubKey, c.witness, flags, c.checker);
  const result = run(c.flags);
  expect(result.ok ? 'OK' : result.error).toBe(c.expected);
  let seed = (0x12345678 + i) >>> 0;
  for (let j = 0; j < 16; j++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const random = seed & ((1 << 21) - 1);
    const flags = result.ok ? c.flags & random : c.flags | random;
    if ((flags & FLAGS.CLEANSTACK) && (!(flags & FLAGS.P2SH) || !(flags & FLAGS.WITNESS))) continue;
    if ((flags & FLAGS.WITNESS) && !(flags & FLAGS.P2SH)) continue;
    expect(run(flags).ok, `variation ${j}, flags ${flags}`).toBe(result.ok);
  }
}, 30000);

it.each(hashRows)('Core legacy sighash %#: input %s', (raw, script, index, type, expected) => {
  const tx = parseTransaction(hexToBytes(raw)).tx;
  expect(bytesToHex(legacySighash(tx, index, hexToBytes(script), type).reverse())).toBe(expected);
});

it('loads every independent Core vector', () => {
  expect(coreRows).toHaveLength(1284);
  expect(hashRows).toHaveLength(500);
});
