import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { bytesToHex, hexToBytes } from '../src/bytes.js';
import { N } from '../src/field.js';
import { pureSha1 } from '../src/hashes/sha1.js';
import { encodeDER } from '../src/der.js';
import { encodePoint, publicKeyFromPrivate } from '../src/keys.js';
import { parseAsm } from '../src/interpreter/asm.js';
import { rejectingChecker } from '../src/interpreter/checker.js';
import { canonicalKey, compressedKey, definedHashType, laxPoint, parseDerLax, validSignatureEncoding,
  checkKeyEncoding, checkSignatureEncoding } from '../src/interpreter/encoding.js';
import { evalScript } from '../src/interpreter/eval.js';
import { ScriptFailure, errorName } from '../src/interpreter/errors.js';
import { FLAGS, relayFlags } from '../src/interpreter/flags.js';
import { castToBool, checkMinimalPush, decodeNumber, encodeNumber } from '../src/interpreter/number.js';
import { isOpSuccess, isPushOnly, pushData, readOp } from '../src/interpreter/opcodes.js';
import { findAndDelete } from '../src/interpreter/script-code.js';
import { verifyScript } from '../src/interpreter/verify.js';
import { concat } from '../src/writer.js';

it('round trips signed script numbers and distinguishes negative zero and nonminimal encodings', () => {
  for (const n of [-0xffffffffn, -128n, -127n, -1n, 0n, 1n, 16n, 127n, 128n, 255n, 256n, 0xffffffffn]) {
    expect(decodeNumber(encodeNumber(n), true, 5)).toBe(n);
  }
  for (const hex of ['00', '80', '0000', '0080', '0100']) {
    expect(() => decodeNumber(hexToBytes(hex), true)).toThrow(ScriptFailure);
  }
  for (const hex of ['', '00', '80', '000080']) expect(castToBool(hexToBytes(hex))).toBe(false);
  for (const hex of ['01', '8000', '0081', '0001']) expect(castToBool(hexToBytes(hex))).toBe(true);
  expect(() => decodeNumber(new Uint8Array(5))).toThrow('Script number');
  expect(decodeNumber(new Uint8Array(5), false, 5)).toBe(0n);
});
it('reads direct pushes and every PUSHDATA width, including broken lengths', () => {
  for (const length of [0, 1, 75, 76, 255, 256, 520, 521, 65535, 65536]) {
    const data = new Uint8Array(length).fill(17); const script = pushData(data);
    const op = readOp(script);
    expect(op.data).toEqual(data); expect(op.next).toBe(script.length);
    expect(checkMinimalPush(data, op.opcode)).toBe(true);
    op.data.fill(0); expect(op.data).toEqual(data);
  }
  for (const hex of ['', '01', '4c', '4d01', '4e000000', '4effffffff', '4c02ff']) {
    expect(() => readOp(hexToBytes(hex))).toThrow('Opcode missing');
  }
  expect(() => readOp(hexToBytes('51'), -1)).toThrow();
  expect(() => readOp(hexToBytes('51'), 0.5)).toThrow();
  for (const [hex, op] of [['', 0], ['01', 81], ['10', 96], ['81', 79]] as const) {
    expect(checkMinimalPush(hexToBytes(hex), op)).toBe(true);
    expect(checkMinimalPush(hexToBytes(hex), 76)).toBe(false);
  }
  expect(isPushOnly(hexToBytes('50514c00'))).toBe(true);
  expect(isPushOnly(hexToBytes('4c'))).toBe(false);
  expect(isPushOnly(hexToBytes('61'))).toBe(false);
  expect(isOpSuccess(255)).toBe(false); expect(isOpSuccess(254)).toBe(true);
});
it('deletes only at opcode boundaries and preserves malformed suffixes', () => {
  expect(bytesToHex(findAndDelete(hexToBytes('00ab01abab4c'), hexToBytes('ab')).script)).toBe('0001ab4c');
  expect(findAndDelete(hexToBytes('000051'), hexToBytes('00')).count).toBe(2);
  expect(findAndDelete(hexToBytes('51'), new Uint8Array())).toEqual({ script: hexToBytes('51'), count: 0 });
});
it('keeps lax DER and hybrid public keys confined to the interpreter', () => {
  const der = encodeDER({ r: 1n, s: N - 1n }); const sig = concat(der, hexToBytes('01'));
  expect(validSignatureEncoding(sig)).toBe(true);
  expect(validSignatureEncoding(hexToBytes('0001'))).toBe(false);
  expect(definedHashType(sig)).toBe(true); expect(definedHashType(hexToBytes('80'))).toBe(false);
  expect(() => checkSignatureEncoding(sig, FLAGS.LOW_S)).toThrow('S value');
  expect(() => checkSignatureEncoding(concat(der, hexToBytes('04')), FLAGS.STRICTENC)).toThrow('hash type');
  expect(() => checkSignatureEncoding(hexToBytes('01'), FLAGS.DERSIG)).toThrow('Non-canonical DER');
  expect(() => checkSignatureEncoding(new Uint8Array(), relayFlags())).not.toThrow();
  expect(parseDerLax(hexToBytes('3080020101020101ffff'))).toEqual({ r: 1n, s: 1n });
  expect(parseDerLax(hexToBytes('3000020181020101'))).toEqual({ r: 129n, s: 1n });
  expect(parseDerLax(encodeDER({ r: N, s: 1n }))).toEqual({ r: 0n, s: 0n });
  for (const hex of ['', '30', '3084', '3000', '300002', '30000284', '3000028104ff',
    '3000020101', '300002010102', '30000201010284', '30000201010201']) {
    expect(parseDerLax(hexToBytes(hex))).toBeNull();
  }
  const pub = encodePoint(publicKeyFromPrivate(7n), false);
  const hybrid = new Uint8Array([6 | (pub[64]! & 1), ...pub.slice(1)]);
  expect(laxPoint(hybrid)).toEqual(publicKeyFromPrivate(7n));
  hybrid[0] = hybrid[0]! ^ 1; expect(() => laxPoint(hybrid)).toThrow('parity');
  expect(canonicalKey(pub)).toBe(true); expect(compressedKey(pub)).toBe(false);
  expect(() => checkKeyEncoding(hybrid, FLAGS.STRICTENC, false)).toThrow('neither');
  expect(() => checkKeyEncoding(pub, FLAGS.WITNESS_PUBKEYTYPE, true)).toThrow('non-compressed');
});
it('owns inputs, result stacks and trace snapshots, and traces failing and skipped instructions', () => {
  const input = [hexToBytes('01')]; const observed: number[] = [];
  const result = evalScript(input, parseAsm('DUP 0 IF DROP ENDIF ADD'), 0, rejectingChecker,
    'BASE', {}, s => {
    observed.push(s.stack.length); s.stack.forEach(b => b.fill(0));
  });
  expect(result.ok).toBe(true); expect(result.stack).toEqual([hexToBytes('02')]);
  result.stack[0]!.fill(0); expect(result.stack).toEqual([hexToBytes('02')]);
  expect(input).toEqual([hexToBytes('01')]); expect(observed).toEqual([2, 3, 2, 2, 2, 1]);
  const failed = evalScript([], parseAsm('DROP'), 0, rejectingChecker, 'BASE', {}, s => {
    expect(s.error).toBe('INVALID_STACK_OPERATION'); expect(s.position).toBe(0);
  });
  expect(failed).toMatchObject({ ok: false, error: 'INVALID_STACK_OPERATION' });
  expect(errorName(new ScriptFailure('OP_RETURN'))).toBe('OP_RETURN');
});
it.each(['', 'abc', 'a'.repeat(55), 'b'.repeat(56), 'c'.repeat(64), 'd'.repeat(1000)])(
  'implements browser SHA-1 across block boundaries %#', text => {
    const bytes = new TextEncoder().encode(text);
    expect(bytesToHex(pureSha1(bytes))).toBe(createHash('sha1').update(bytes).digest('hex'));
  });
it('sandbox rejects actual signature and lock attempts and never concatenates scripts', () => {
  const check = (sig: string, pub: string) => verifyScript(parseAsm(sig), parseAsm(pub), [],
    relayFlags(), rejectingChecker);
  expect(check('2 3', 'ADD 5 EQUAL')).toEqual({ ok: true });
  expect(check('', '0 CHECKLOCKTIMEVERIFY')).toEqual({ ok: false, error: 'UNSATISFIED_LOCKTIME' });
  expect(check('', '0 0 CHECKSIG')).toEqual({ ok: false, error: 'SIG_FINDANDDELETE' });
  expect(check('0 0', 'CHECKSIG')).toEqual({ ok: false, error: 'PUBKEYTYPE' });
  expect(check('1 IF', '1 ENDIF')).toEqual({ ok: false, error: 'UNBALANCED_CONDITIONAL' });
  expect(() => rejectingChecker.checkSchnorr(new Uint8Array(), new Uint8Array(), {}))
    .toThrow('Invalid Schnorr signature');
});
