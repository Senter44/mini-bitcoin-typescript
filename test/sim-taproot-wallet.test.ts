import { expect, it } from 'vitest';
import { bytesToHex, hexToBytes } from '../src/bytes.js';
import { publicKeyFromPrivate } from '../src/keys.js';
import { xOnly } from '../src/schnorr.js';
import { controlBlock, tapLeafHash, taprootTweak } from '../src/taproot.js';
import { vsize } from '../src/transaction.js';
import { verifySpend } from '../src/verify-input.js';
import { concat } from '../src/writer.js';
import { dustThreshold } from '../src/sim/mempool.js';
import { taprootPlan, taprootPaths } from '../src/sim/taproot-data.js';
import { buildTaprootSpend, signTaprootKeyInput, tapscriptSingleKey, tapscriptThreshold }
  from '../src/sim/taproot-wallet.js';

const internal = xOnly(publicKeyFromPrivate(1n));
const backup = xOnly(publicKeyFromPrivate(2n));
const leaf = { script: tapscriptSingleKey(backup) };
const root = tapLeafHash(leaf);
const spendable = { outpoint: 'ab'.repeat(32) + ':3', coin: { height: 1, coinbase: false, order: 1,
  value: 100000000n, scriptPubKey: concat(hexToBytes('5120'), taprootTweak(internal, root).outputKey) } };
const payee = hexToBytes('0014' + '12'.repeat(20));

it('builds both DEFAULT paths with exact fees before signing, preserving caller data', () => {
  const paths = [{ kind: 'key' as const, privateKey: 1n, root }, { kind: 'script' as const, leaf,
    control: controlBlock(internal, leaf, []), keys: [2n] }];
  for (const path of paths) {
    const payment = buildTaprootSpend(spendable, payee, 10n, path);
    expect(payment.fee).toBe(BigInt(vsize(payment.tx)) * 10n);
    expect(payment.tx.outputs[0]!.value).toBe(spendable.coin.value - payment.fee);
    expect(payment.tx.inputs[0]!.witness[0]).toHaveLength(64);
    expect(verifySpend(payment.tx, 0, spendable.coin, { prevouts: [spendable.coin] })).toEqual({ ok: true });
    payment.tx.inputs[0]!.witness[0]!.fill(0);
    expect(verifySpend(payment.tx, 0, spendable.coin, { prevouts: [spendable.coin] })).toEqual({ ok: true });
    expect(Object.isFrozen(payment)).toBe(true);
  }
  expect(dustThreshold(spendable.coin.scriptPubKey)).toBe(330n);
  expect(dustThreshold(payee)).toBe(294n);
});

it('builds bounded threshold templates and signs in reversed witness order with empty votes', () => {
  const script = tapscriptThreshold([backup, internal], 1);
  expect(bytesToHex(script)).toBe('20' + bytesToHex(backup) + 'ac20' + bytesToHex(internal) + 'ba519c');
  const customLeaf = { script };
  const customRoot = tapLeafHash(customLeaf);
  const coin = { ...spendable, coin: { ...spendable.coin,
    scriptPubKey: concat(hexToBytes('5120'), taprootTweak(internal, customRoot).outputKey) } };
  const payment = buildTaprootSpend(coin, payee, 10n, { kind: 'script', leaf: customLeaf,
    control: controlBlock(internal, customLeaf, []), keys: [2n, null] });
  expect(payment.tx.inputs[0]!.witness.map(i => i.length)).toEqual([0, 64, 70, 33]);
  expect(verifySpend(payment.tx, 0, coin.coin, { prevouts: [coin.coin] })).toEqual({ ok: true });
  for (const m of [0, 3, 1.5]) expect(() => tapscriptThreshold([internal, backup], m)).toThrow(RangeError);
  for (const keys of [[internal], Array.from({ length: 17 }, () => internal)]) {
    expect(() => tapscriptThreshold(keys, 1)).toThrow(RangeError);
  }
  expect(() => tapscriptSingleKey(new Uint8Array(31))).toThrow(RangeError);
});

it('rejects bad rates, insufficient coins and a key that does not own the output', () => {
  const path = { kind: 'key' as const, privateKey: 1n, root };
  expect(() => buildTaprootSpend(spendable, payee, -1n, path)).toThrow(RangeError);
  expect(() => buildTaprootSpend(spendable, payee, 100000000n, path)).toThrow(/insufficient funds/);
  const tx = buildTaprootSpend(spendable, payee, 10n, path).tx;
  expect(() => signTaprootKeyInput(tx, 0, [spendable.coin], 2n, root)).toThrow(/match/);
});

it('preserves the private plan when callers inspect its paths and byte arrays', () => {
  const plan = taprootPlan();
  for (const path of taprootPaths(plan)) {
    expect(Object.isFrozen(path)).toBe(true);
    if (path.kind === 'key') {
      const root = path.root!.slice(); path.root!.fill(0);
      expect(path.root).toEqual(root);
    } else {
      const control = path.control.slice(); path.control.fill(0);
      expect(path.control).toEqual(control);
      expect(Object.isFrozen(path.keys)).toBe(true);
    }
  }
});
