// Boundary tests added in review: each one catches a one-character change that the rest of the suite missed.
import { expect, it } from 'vitest';
import { hexToBytes } from '../src/bytes.js';
import { encodeDER } from '../src/der.js';
import { sign } from '../src/ecdsa.js';
import { hash160, sha256 } from '../src/hash.js';
import { encodePoint, publicKeyFromPrivate } from '../src/keys.js';
import { xOnly } from '../src/schnorr.js';
import { legacySighash } from '../src/sighash.js';
import { controlBlock, taprootTweak, tapLeafHash } from '../src/taproot.js';
import type { Transaction } from '../src/transaction.js';
import { verifySpend } from '../src/verify-input.js';
import { concat } from '../src/writer.js';
import { parseAsm } from '../src/interpreter/asm.js';
import { rejectingChecker } from '../src/interpreter/checker.js';
import type { SignatureChecker } from '../src/interpreter/checker.js';
import { scriptErrorText } from '../src/interpreter/errors.js';
import { evalScript } from '../src/interpreter/eval.js';
import { blockFlags, relayFlags, FLAGS } from '../src/interpreter/flags.js';
import { pushData } from '../src/interpreter/opcodes.js';
import { verifyScript } from '../src/interpreter/verify.js';

const bad = (error: string) => ({ ok: false, error });
const p2wsh = (script: Uint8Array) => concat(hexToBytes('0020'), sha256(script));
const p2sh = (script: Uint8Array) => concat(hexToBytes('a914'), hash160(script), hexToBytes('87'));
function tapSpend(script: Uint8Array, items: readonly Uint8Array[]) {
  const key = xOnly(publicKeyFromPrivate(7n)); const leaf = { script };
  const output = taprootTweak(key, tapLeafHash(leaf)).outputKey;
  const coin = { value: 10000n, scriptPubKey: concat(hexToBytes('5120'), output) };
  const tx: Transaction = { version: 2, locktime: 0, outputs: [{ ...coin, value: 9000n }],
    inputs: [{ prevTxid: new Uint8Array(32), vout: 0, scriptSig: new Uint8Array(), sequence: 1,
      witness: [...items, script, controlBlock(key, leaf, [])] }] };
  return verifySpend(tx, 0, coin, { prevouts: [coin] });
}
function recordingChecker() {
  const codes: Uint8Array[] = [];
  const checker: SignatureChecker = { ...rejectingChecker,
    checkECDSA: (_sig, _key, code) => { codes.push(code.slice()); return true; } };
  return { codes, checker };
}

it('signs the script after the last separator, and deletes the signature only in legacy scripts', () => {
  const sig = hexToBytes('aabbcc'); const key = hexToBytes('02' + '11'.repeat(32));
  const after = concat(pushData(sig), parseAsm('DROP CHECKSIG'));
  const script = concat(parseAsm('CODESEPARATOR'), after);
  const legacy = recordingChecker();
  expect(evalScript([sig, key], script, 0, legacy.checker, 'BASE').ok).toBe(true);
  expect(legacy.codes).toEqual([parseAsm('DROP CHECKSIG')]);
  const segwit = recordingChecker();
  expect(evalScript([sig, key], script, 0, segwit.checker, 'WITNESS_V0').ok).toBe(true);
  expect(segwit.codes).toEqual([after]);
});
it('treats a CSV number with only the disable bit set as a NOP', () => {
  const csv = (n: string) => verifyScript(new Uint8Array(), parseAsm(`${n} CHECKSEQUENCEVERIFY`), [],
    FLAGS.CHECKSEQUENCEVERIFY, rejectingChecker);
  expect(csv('2147483648')).toEqual({ ok: true });
  expect(csv('1073741824')).toEqual(bad('UNSATISFIED_LOCKTIME'));
});
it('spends exactly the tapscript signature budget, and fails one witness byte below it', () => {
  // Three passing signatures cost 150. Budget = serialized witness size + 50 = (48 + pad) + 50.
  const script = parseAsm('DROP DUP 1 CHECKSIGVERIFY DUP 1 CHECKSIGVERIFY 1 CHECKSIG');
  const spend = (pad: number) => tapSpend(script, [hexToBytes('01'), new Uint8Array(pad)]);
  expect(spend(52)).toEqual({ ok: true });
  expect(spend(51)).toEqual({ ok: false, reason: scriptErrorText('TAPSCRIPT_VALIDATION_WEIGHT') });
});
it('limits the initial tapscript stack to 1,000 items before running the script', () => {
  const items = (n: number) => Array.from({ length: n }, () => new Uint8Array());
  expect(tapSpend(new Uint8Array(), items(1000)))
    .toEqual({ ok: false, reason: scriptErrorText('CLEANSTACK') });
  expect(tapSpend(new Uint8Array(), items(1001)))
    .toEqual({ ok: false, reason: scriptErrorText('STACK_SIZE') });
});
it('limits each initial witness item to 520 bytes even when the script drops it', () => {
  const script = parseAsm('DROP 1');
  const check = (size: number) => verifyScript(new Uint8Array(), p2wsh(script),
    [new Uint8Array(size), script], blockFlags(), rejectingChecker);
  expect(check(520)).toEqual({ ok: true });
  expect(check(521)).toEqual(bad('PUSH_SIZE'));
});
it('accepts pay-to-anchor natively but treats a P2SH-wrapped anchor as a future version', () => {
  const anchor = hexToBytes('51024e73');
  expect(verifyScript(new Uint8Array(), anchor, [], relayFlags(), rejectingChecker)).toEqual({ ok: true });
  const wrapped = (flags: number) =>
    verifyScript(pushData(anchor), p2sh(anchor), [], flags, rejectingChecker);
  expect(wrapped(blockFlags())).toEqual({ ok: true });
  expect(wrapped(relayFlags())).toEqual(bad('DISCOURAGE_UPGRADABLE_WITNESS_PROGRAM'));
});
it('refuses uncompressed keys by relay policy only inside SegWit v0 scripts', () => {
  // The empty signature sits in the unlocking side: legacy FindAndDelete would remove an OP_0 in the lock.
  const script = concat(pushData(encodePoint(publicKeyFromPrivate(1n), false)), parseAsm('CHECKSIG NOT'));
  const legacy = verifyScript(parseAsm('0'), script, [], relayFlags(), rejectingChecker);
  expect(legacy).toEqual({ ok: true });
  const segwit = (flags: number) => verifyScript(new Uint8Array(), p2wsh(script),
    [new Uint8Array(), script], flags, rejectingChecker);
  expect(segwit(blockFlags())).toEqual({ ok: true });
  expect(segwit(relayFlags())).toEqual(bad('WITNESS_PUBKEYTYPE'));
});
it('keeps the legacy SIGHASH_SINGLE bug: a signature over the number one spends the input', () => {
  const key = encodePoint(publicKeyFromPrivate(5n));
  const lock = concat(parseAsm('DUP HASH160'), pushData(hash160(key)), parseAsm('EQUALVERIFY CHECKSIG'));
  const input = { prevTxid: new Uint8Array(32), vout: 0, scriptSig: new Uint8Array(), sequence: 0xffffffff,
    witness: [] };
  const tx: Transaction = { version: 1, locktime: 0, inputs: [input, { ...input, vout: 1 }],
    outputs: [{ value: 1000n, scriptPubKey: lock }] };
  // Core returns uint256::ONE, whose 32 bytes are 01 followed by 31 zero bytes.
  const one = hexToBytes('01' + '00'.repeat(31));
  expect(legacySighash(tx, 1, lock, 3)).toEqual(one);
  expect(legacySighash(tx, 0, lock, 3)).not.toEqual(one);
  const sig = concat(encodeDER(sign(one, 5n)), hexToBytes('03'));
  const scriptSig = concat(pushData(sig), pushData(key));
  const spent = { ...tx, inputs: [input, { ...input, vout: 1, scriptSig }] };
  expect(verifySpend(spent, 1, { value: 2000n, scriptPubKey: lock })).toEqual({ ok: true });
});
