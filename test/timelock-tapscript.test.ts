import { expect, it } from 'vitest';
import { hexToBytes } from '../src/bytes.js';
import { publicKeyFromPrivate } from '../src/keys.js';
import { xOnly } from '../src/schnorr.js';
import { controlBlock, tapLeafHash, taprootTweak } from '../src/taproot.js';
import { verifySpend } from '../src/verify-input.js';
import { concat } from '../src/writer.js';
import { buildTaprootSpend, tapscriptTimelock, withTaprootWitness } from '../src/sim/taproot-wallet.js';

const internal = xOnly(publicKeyFromPrivate(1n));
const backup = xOnly(publicKeyFromPrivate(2n));
const payee = hexToBytes('0014' + '12'.repeat(20));
function spend(script: Uint8Array, options = { sequence: 6, locktime: 125 }) {
  const leaf = { script };
  const coin = { value: 100000n, height: 116, coinbase: false, order: 1,
    scriptPubKey: concat(hexToBytes('5120'), taprootTweak(internal, tapLeafHash(leaf)).outputKey) };
  const { tx } = buildTaprootSpend({ outpoint: 'ab'.repeat(32) + ':0', coin }, payee, 10n,
    { kind: 'script', leaf, control: controlBlock(internal, leaf, []), keys: [2n] }, options);
  return { tx, verify: (t = tx) => verifySpend(t, 0, coin, { prevouts: [coin] }) };
}

it.each(['after-height', 'after-blocks'] as const)('verifies %s before signatures', kind => {
  const script = tapscriptTimelock(kind, kind === 'after-height' ? 125n : 6n, backup);
  const good = spend(script);
  expect(good.verify()).toEqual({ ok: true });
  const bad = spend(script, { sequence: 1, locktime: 122 });
  for (const sig of [new Uint8Array(), new Uint8Array(64)]) {
    const wrong = withTaprootWitness(bad.tx, 0, [sig, ...bad.tx.inputs[0]!.witness.slice(1)]);
    expect(bad.verify(wrong)).toEqual({ ok: false, reason: 'Locktime requirement not satisfied' });
  }
  expect(good.verify(withTaprootWitness(good.tx, 0,
    [new Uint8Array(), ...good.tx.inputs[0]!.witness.slice(1)]))).toEqual({ ok: false,
    reason: 'Script evaluated without error but finished with a false/empty top stack element' });
  expect(good.verify(withTaprootWitness(good.tx, 0,
    [new Uint8Array(), ...good.tx.inputs[0]!.witness]))).toEqual({ ok: false,
    reason: 'Stack size must be exactly one after execution' });
  for (const changes of [{ version: 3 }, { locktime: 126 },
    { inputs: good.tx.inputs.map(i => ({ ...i, sequence: 7 })) }]) {
    expect(good.verify({ ...good.tx, ...changes }))
      .toEqual({ ok: false, reason: 'Invalid Schnorr signature' });
  }
});

it('rejects nonminimal numbers and reports negative numbers before signature errors', () => {
  for (const number of ['0106', '027d00', '4c0106', '06000000000000', '61']) {
    const s = spend(concat(hexToBytes(number + 'b27520'), backup, hexToBytes('ac')));
    expect(s.verify()).toEqual({ ok: false, reason: 'Unsupported tapscript template' });
  }
  for (const kind of ['after-height', 'after-blocks'] as const) {
    const s = spend(tapscriptTimelock(kind, -1n, backup));
    expect(s.verify()).toEqual({ ok: false, reason: 'Negative locktime' });
  }
  expect(spend(tapscriptTimelock('after-height', 0n, backup)).verify()).toEqual({ ok: true });
});
