import { expect, it } from 'vitest';
import { hexToBytes } from '../src/bytes.js';
import { sha256, hash160 } from '../src/hash.js';
import { publicKeyFromPrivate } from '../src/keys.js';
import { schnorrSign, xOnly } from '../src/schnorr.js';
import { taprootSighash } from '../src/sighash.js';
import { controlBlock, tapLeafHash, taprootTweak } from '../src/taproot.js';
import type { Transaction } from '../src/transaction.js';
import { verifySpend } from '../src/verify-input.js';
import { verifyTaproot } from '../src/verify-taproot.js';
import { concat } from '../src/writer.js';
import { parseAsm } from '../src/interpreter/asm.js';
import { rejectingChecker } from '../src/interpreter/checker.js';
import { evalScript } from '../src/interpreter/eval.js';
import { blockFlags, relayFlags, FLAGS } from '../src/interpreter/flags.js';
import { pushData } from '../src/interpreter/opcodes.js';
import { verifyScript } from '../src/interpreter/verify.js';

const bad = (error: string) => ({ ok: false, error });
const run = (asm: string, flags = 0) => verifyScript(new Uint8Array(), parseAsm(asm), [],
  flags, rejectingChecker);
const witness = (asm: string, flags = blockFlags(), items: readonly Uint8Array[] = []) => {
  const script = parseAsm(asm);
  return verifyScript(new Uint8Array(), concat(hexToBytes('0020'), sha256(script)),
    [...items, script], flags, rejectingChecker);
};
function tap(script: Uint8Array, items: readonly Uint8Array[] = []) {
  const key = xOnly(publicKeyFromPrivate(7n)); const leaf = { script };
  const leafHash = tapLeafHash(leaf);
  const output = taprootTweak(key, leafHash).outputKey;
  const coin = { value: 10000n, scriptPubKey: concat(hexToBytes('5120'), output) };
  const tx: Transaction = { version: 2, locktime: 0, outputs: [{ ...coin, value: 9000n }],
    inputs: [{ prevTxid: new Uint8Array(32), vout: 0, scriptSig: new Uint8Array(), sequence: 1,
      witness: [...items, script, controlBlock(key, leaf, [])] }] };
  return { tx, coin, key, output, leafHash };
}
it('counts and rejects forbidden instructions even in skipped branches', () => {
  for (const op of ['CAT', 'MUL']) expect(run(`0 IF ${op} ENDIF 1`)).toEqual(bad('DISABLED_OPCODE'));
  for (const op of ['VERIF', 'VERNOTIF']) expect(run(`0 IF ${op} ENDIF 1`)).toEqual(bad('BAD_OPCODE'));
  expect(run(`0 IF ${'NOP '.repeat(200)}ENDIF 1`)).toEqual(bad('OP_COUNT'));
  expect(run('0 IF RETURN ENDIF 1')).toEqual({ ok: true });
});
it('enforces push, script and combined stack limits independently of truthiness', () => {
  expect(run(`0 IF 0x${'4d0902' + '00'.repeat(521)} ENDIF 1`)).toEqual(bad('PUSH_SIZE'));
  expect(run('1 '.repeat(10001))).toEqual(bad('SCRIPT_SIZE'));
  expect(run('1 '.repeat(1001))).toEqual(bad('STACK_SIZE'));
  expect(run('1 TOALTSTACK ' + '1 '.repeat(1000))).toEqual(bad('STACK_SIZE'));
  expect(run('4294967295 1ADD')).toEqual(bad('SCRIPTNUM'));
});
it('separates witness MINIMALIF policy from tapscript consensus, and witness CLEANSTACK', () => {
  expect(witness('2 IF 1 ENDIF')).toEqual({ ok: true });
  expect(witness('2 IF 1 ENDIF', relayFlags())).toEqual(bad('MINIMALIF'));
  expect(witness('1 1')).toEqual(bad('CLEANSTACK'));
  expect(run('1 1')).toEqual({ ok: true });
  expect(run('1 1', relayFlags())).toEqual(bad('CLEANSTACK'));
  const t = tap(parseAsm('2 IF 1 ENDIF'));
  expect(verifySpend(t.tx, 0, t.coin, { prevouts: [t.coin] }))
    .toEqual({ ok: false, reason: 'OP_IF/NOTIF argument must be minimal in tapscript' });
});
it('keeps P2SH copies and witness malleability checks independent', () => {
  const redeem = parseAsm('1'); const pub = concat(hexToBytes('a914'), hash160(redeem), hexToBytes('87'));
  const check = (sig: Uint8Array, items: readonly Uint8Array[] = []) =>
    verifyScript(sig, pub, items, blockFlags(), rejectingChecker);
  expect(check(pushData(redeem))).toEqual({ ok: true });
  expect(check(concat(parseAsm('NOP'), pushData(redeem)))).toEqual(bad('SIG_PUSHONLY'));
  expect(check(pushData(redeem), [hexToBytes('01')])).toEqual(bad('WITNESS_UNEXPECTED'));
  const program = concat(hexToBytes('0020'), sha256(redeem));
  expect(verifyScript(parseAsm('0'), program, [redeem], blockFlags(), rejectingChecker))
    .toEqual(bad('WITNESS_MALLEATED'));
  const wrapped = concat(hexToBytes('a914'), hash160(program), hexToBytes('87'));
  expect(verifyScript(concat(hexToBytes('4c22'), program), wrapped, [redeem],
    blockFlags(), rejectingChecker)).toEqual(bad('WITNESS_MALLEATED_P2SH'));
});
it('distinguishes NULLFAIL from false signatures and activates NULLDUMMY with SegWit', () => {
  expect(run('1 1 CHECKSIG')).toEqual(bad('EVAL_FALSE'));
  expect(run('1 1 CHECKSIG', FLAGS.NULLFAIL)).toEqual(bad('NULLFAIL'));
  expect(run('0 1 CHECKSIG NOT', FLAGS.NULLFAIL)).toEqual({ ok: true });
  expect(run('1 0 0 CHECKMULTISIG', blockFlags(false))).toEqual({ ok: true });
  expect(run('1 0 0 CHECKMULTISIG', blockFlags())).toEqual(bad('SIG_NULLDUMMY'));
  expect(run('0 CHECKSEQUENCEVERIFY', relayFlags())).toEqual(bad('UNSATISFIED_LOCKTIME'));
});
it('scans OP_SUCCESS before execution and stack limits, but respects malformed pushes before it', () => {
  for (const script of [hexToBytes('6a50'), hexToBytes('6350'), hexToBytes('504c')]) {
    const t = tap(script, [new Uint8Array(521)]);
    expect(verifySpend(t.tx, 0, t.coin, { prevouts: [t.coin] })).toEqual({ ok: true });
    expect(verifySpend(t.tx, 0, t.coin, { prevouts: [t.coin], policy: true }))
      .toEqual({ ok: false, policyOnly: true, reason: 'OP_SUCCESSx reserved for soft-fork upgrades' });
  }
  const t = tap(hexToBytes('4c50'));
  expect(verifySpend(t.tx, 0, t.coin, { prevouts: [t.coin] }))
    .toEqual({ ok: false, reason: 'Opcode missing or not understood' });
});
it('debits the serialized witness budget once per nonempty signature, including unknown key types', () => {
  const t = tap(parseAsm('DUP 1 CHECKSIGVERIFY DUP 1 CHECKSIGVERIFY 1 CHECKSIG'), [hexToBytes('01')]);
  expect(verifySpend(t.tx, 0, t.coin, { prevouts: [t.coin] }))
    .toEqual({ ok: false, reason: 'Too much signature validation relative to witness weight' });
  const empty = tap(parseAsm('0 1 CHECKSIG NOT'));
  expect(verifySpend(empty.tx, 0, empty.coin, { prevouts: [empty.coin] })).toEqual({ ok: true });
});
it('signs the opcode index of the last executed tapscript separator and rejects the default position', () => {
  const script = concat(parseAsm('0 IF CODESEPARATOR ENDIF CODESEPARATOR'),
    pushData(xOnly(publicKeyFromPrivate(7n))), hexToBytes('ac'));
  const t = tap(script);
  const sig = (position: number) => schnorrSign(taprootSighash(t.tx, 0, [t.coin], 0,
    { leafHash: t.leafHash, codeSeparatorPosition: position }), 7n);
  const spend = (position: number) => ({ ...t.tx, inputs: [{ ...t.tx.inputs[0]!,
    witness: [sig(position), ...t.tx.inputs[0]!.witness] }] });
  expect(verifySpend(spend(4), 0, t.coin, { prevouts: [t.coin] })).toEqual({ ok: true });
  expect(verifySpend(spend(0xffffffff), 0, t.coin, { prevouts: [t.coin] }))
    .toEqual({ ok: false, reason: 'Invalid Schnorr signature' });
  expect(() => verifyTaproot(spend(4), 0, t.output, [t.coin])).not.toThrow();
  expect(() => verifyTaproot(spend(4), 0, t.output, [])).toThrow('Taproot needs every spent output');
});
it('exposes independent alt-stack snapshots to both trace consumers and callers', () => {
  const result = evalScript([], parseAsm('1 TOALTSTACK 1'), 0, rejectingChecker, 'BASE', {}, step => {
    step.altStack.forEach(item => item.fill(99));
  });
  expect(result.altStack).toEqual([hexToBytes('01')]);
  result.altStack[0]!.fill(99);
  expect(result.altStack).toEqual([hexToBytes('01')]);
});
it('owns the executing script and execution-data bytes even across a trace callback', () => {
  const script = parseAsm('1 1 ADD');
  const leafHash = new Uint8Array(32).fill(7); const annex = hexToBytes('5001');
  const result = evalScript([], script, 0, rejectingChecker, 'TAPSCRIPT', { leafHash, annex }, () => {
    script.fill(0); leafHash.fill(0); annex.fill(0);
  });
  expect(result.stack).toEqual([hexToBytes('02')]);
  expect(result.exec.leafHash).toEqual(new Uint8Array(32).fill(7));
  expect(result.exec.annex).toEqual(hexToBytes('5001'));
  result.exec.leafHash!.fill(99); result.exec.annex!.fill(99);
  expect(result.exec.leafHash).toEqual(new Uint8Array(32).fill(7));
  expect(result.exec.annex).toEqual(hexToBytes('5001'));
});
