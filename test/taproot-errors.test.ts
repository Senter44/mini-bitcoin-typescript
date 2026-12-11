import { expect, it } from 'vitest';
import { hexToBytes } from '../src/bytes.js';
import { hash160 } from '../src/hash.js';
import { publicKeyFromPrivate } from '../src/keys.js';
import { xOnly, schnorrSign } from '../src/schnorr.js';
import { taprootSighash } from '../src/sighash.js';
import { controlBlock, tapLeafHash, taprootPrivateKey, taprootTweak } from '../src/taproot.js';
import type { TapLeaf } from '../src/taproot.js';
import type { Transaction } from '../src/transaction.js';
import { verifySpend } from '../src/verify-input.js';
import { concat } from '../src/writer.js';

const key = (d: bigint) => xOnly(publicKeyFromPrivate(d));
const single = concat(hexToBytes('20'), key(2n), hexToBytes('ac'));
const pair = concat(single, hexToBytes('20'), key(3n), hexToBytes('ba529c'));
const FALSE = 'Script evaluated without error but finished with a false/empty top stack element';

function example(script = single, leafVersion = 0xc0) {
  const leaf: TapLeaf = { script, leafVersion };
  const root = tapLeafHash(leaf);
  const coin = { value: 100000n,
    scriptPubKey: concat(hexToBytes('5120'), taprootTweak(key(1n), root).outputKey) };
  const tx: Transaction = { version: 2, locktime: 0, inputs: [{ prevTxid: new Uint8Array(32),
    vout: 0, scriptSig: new Uint8Array(), sequence: 0xffffffff, witness: [] }],
  outputs: [{ value: 99000n, scriptPubKey: hexToBytes('0014' + '00'.repeat(20)) }] };
  const control = controlBlock(key(1n), leaf, []);
  const sign = (secret: bigint, scriptPath = true, annex?: Uint8Array, hashType = 0) => {
    const digest = taprootSighash(tx, 0, [coin], hashType,
      { ...(scriptPath ? { leafHash: root } : {}), ...(annex ? { annex } : {}) });
    const sig = schnorrSign(digest, scriptPath ? secret : taprootPrivateKey(secret, root));
    return hashType ? concat(sig, new Uint8Array([hashType])) : sig;
  };
  const withStack = (witness: readonly Uint8Array[]): Transaction =>
    ({ ...tx, inputs: [{ ...tx.inputs[0]!, witness }] });
  const check = (witness: readonly Uint8Array[], policy = false) =>
    verifySpend(withStack(witness), 0, coin, { prevouts: [coin], policy });
  return { tx, coin, sign, control, check, withStack, root };
}
const failed = (reason: string) => ({ ok: false, reason });

it('checks empty witness, signature size and hash type before cryptographic verification', () => {
  const e = example();
  expect(e.check([])).toEqual(failed('Witness program was passed an empty witness'));
  expect(e.check([new Uint8Array()])).toEqual(failed('Invalid Schnorr signature size'));
  const sig = e.sign(1n, false);
  expect(e.check([sig])).toEqual({ ok: true });
  for (const type of [0, 4, 0x80, 0xff]) {
    expect(e.check([concat(sig, new Uint8Array([type]))]))
      .toEqual(failed('Invalid Schnorr signature hash type'));
  }
  expect(e.check([new Uint8Array(64)])).toEqual(failed('Invalid Schnorr signature'));
  const noOutput = { ...e.withStack([concat(sig, hexToBytes('03'))]), outputs: [] };
  expect(verifySpend(noOutput, 0, e.coin, { prevouts: [e.coin] }))
    .toEqual(failed('Invalid Schnorr signature hash type'));
});

it('commits to an annex on both paths and requires two items before recognizing it', () => {
  const e = example();
  const annex = hexToBytes('50aa');
  expect(e.check([e.sign(1n, false, annex), annex])).toEqual({ ok: true });
  expect(e.check([e.sign(2n, true, annex), single, e.control, annex])).toEqual({ ok: true });
  expect(e.check([e.sign(1n, false), annex])).toEqual(failed('Invalid Schnorr signature'));
  expect(e.check([annex])).toEqual(failed('Invalid Schnorr signature size'));
  expect(e.check([e.sign(1n, false, annex), hexToBytes('50ab')]))
    .toEqual(failed('Invalid Schnorr signature'));
  expect(e.check([e.sign(1n, false), hexToBytes('51aa')]))
    .toEqual(failed('Invalid Taproot control block size'));
});

it('checks control size before commitment, parity, internal key and leaf version', () => {
  const e = example();
  const sig = e.sign(2n);
  for (const length of [0, 32, 34, 64, 33 + 32 * 129]) {
    expect(e.check([sig, single, new Uint8Array(length)]))
      .toEqual(failed('Invalid Taproot control block size'));
  }
  const parity = e.control.slice(); parity[0] = parity[0]! ^ 1;
  const badKey = e.control.slice(); badKey.fill(0xff, 1);
  for (const bad of [parity, badKey, concat(e.control, new Uint8Array(32))]) {
    expect(e.check([sig, single, bad])).toEqual(failed('Witness program hash mismatch'));
  }
  const unknown = example(single, 0xc2);
  expect(unknown.check([single, unknown.control])).toEqual({ ok: true });
  expect(unknown.check([single, unknown.control], true)).toEqual({ ok: false, policyOnly: true,
    reason: 'Taproot version reserved for soft-fork upgrades' });
  expect(e.check([sig, pair, e.control])).toEqual(failed('Witness program hash mismatch'));
});

it('executes CHECKSIGADD in reversed witness order, including missing, empty and extra items', () => {
  const e = example(pair);
  const a = e.sign(2n); const b = e.sign(3n); const empty = new Uint8Array();
  const tail = [pair, e.control];
  expect(e.check([b, a, ...tail])).toEqual({ ok: true });
  expect(e.check([a, b, ...tail])).toEqual(failed('Invalid Schnorr signature'));
  expect(e.check([empty, a, ...tail])).toEqual(failed(FALSE));
  expect(e.check([a, ...tail])).toEqual(failed('Operation not valid with the current stack size'));
  expect(e.check([new Uint8Array(63), ...tail])).toEqual(failed('Invalid Schnorr signature size'));
  expect(e.check(tail)).toEqual(failed('Operation not valid with the current stack size'));
  expect(e.check([empty, b, a, ...tail])).toEqual(failed('Stack size must be exactly one after execution'));
  const one = example();
  expect(one.check([empty, single, one.control])).toEqual(failed(FALSE));
  const oneOfTwo = pair.slice(); oneOfTwo[68] = 0x51;
  const threshold = example(oneOfTwo);
  expect(threshold.check([empty, threshold.sign(2n), oneOfTwo, threshold.control])).toEqual({ ok: true });
  expect(threshold.check([threshold.sign(3n), threshold.sign(2n), oneOfTwo, threshold.control]))
    .toEqual(failed(FALSE));
});

it.each([
  [hexToBytes('51'), null],
  [hexToBytes('5120' + '00'.repeat(32) + '51ae'), 'OP_CHECKMULTISIG(VERIFY) is not available in tapscript'],
  [concat(single, hexToBytes('20'), key(3n), hexToBytes('ba509c')), null],
  ...['ba539c', 'ba529d', 'ac529c'].map(tail =>
    [concat(single, hexToBytes('20'), key(3n), hexToBytes(tail)),
      'Operation not valid with the current stack size'] as const),
  [concat(hexToBytes('21'), key(2n), hexToBytes('ac')), null],
] as const)('executes arbitrary tapscript %s after verifying its commitment', (script, error) => {
  const e = example(script);
  expect(e.check([script, e.control])).toEqual(error ? failed(error) : { ok: true });
  if (script.includes(0x50)) {
    expect(e.check([script, e.control], true)).toEqual({ ok: false, policyOnly: true,
      reason: 'OP_SUCCESSx reserved for soft-fork upgrades' });
  } else if (!error) {
    expect(e.check([script, e.control], true)).toEqual({ ok: true });
  }
});

it('only routes native v1/32 to Taproot, requires all coins, and preserves preactivation behavior', () => {
  const e = example();
  const tx = e.withStack([e.sign(1n, false)]);
  expect(verifySpend(tx, 0, e.coin)).toEqual(failed('Taproot needs every spent output'));
  expect(verifySpend(tx, 0, e.coin, { prevouts: [] })).toEqual(failed('Taproot needs every spent output'));
  expect(verifySpend(e.tx, 0, e.coin, { witness: false })).toEqual({ ok: true });
  const wrapped = { ...e.coin,
    scriptPubKey: concat(hexToBytes('a914'), hash160(e.coin.scriptPubKey), hexToBytes('87')) };
  const input = { ...tx.inputs[0]!, scriptSig: concat(hexToBytes('22'), e.coin.scriptPubKey) };
  const wrappedTx = { ...tx, inputs: [input] };
  expect(verifySpend(wrappedTx, 0, wrapped, { prevouts: [wrapped] }))
    .toEqual({ ok: true });
  expect(verifySpend(wrappedTx, 0, wrapped, { prevouts: [wrapped], policy: true }))
    .toEqual({ ok: false, policyOnly: true, reason: 'Witness version reserved for soft-fork upgrades' });
  expect(verifySpend(wrappedTx, 0, wrapped, { witness: false })).toEqual({ ok: true });
  for (const scriptPubKey of [concat(hexToBytes('511f'), new Uint8Array(31)),
    concat(hexToBytes('5220'), new Uint8Array(32))]) {
    expect(verifySpend(tx, 0, { ...e.coin, scriptPubKey })).toEqual(failed(FALSE));
    expect(verifySpend(tx, 0, { ...e.coin, scriptPubKey }, { policy: true })).toEqual(failed(FALSE));
  }
  for (const scriptPubKey of [concat(hexToBytes('511f'), new Uint8Array(31).fill(1)),
    concat(hexToBytes('5220'), new Uint8Array(32).fill(1))]) {
    expect(verifySpend(tx, 0, { ...e.coin, scriptPubKey })).toEqual({ ok: true });
    expect(verifySpend(tx, 0, { ...e.coin, scriptPubKey }, { policy: true }))
      .toEqual({ ok: false, policyOnly: true, reason: 'Witness version reserved for soft-fork upgrades' });
  }
});
