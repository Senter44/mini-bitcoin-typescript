import { expect, it } from 'vitest';
import { spends } from './fixtures.js';
import { parseTransaction, hexToBytes, bytesToHex, txid, verifyInput,
  legacySighash, parseScript, concat, encodePoint, publicKeyFromPrivate,
  serializeTransaction, hash256, writeU32LE, encodeDER, sign, hash160, verifySpend } from '../src/index.js';
import type { Transaction } from '../src/index.js';

const FALSE_TOP = 'Script evaluated without error but finished with a false/empty top stack element';
const parse = (hex: string) => parseTransaction(hexToBytes(hex)).tx;
const push = (data: Uint8Array) => concat(new Uint8Array([data.length]), data);
const withScript = (tx: Transaction, index: number, scriptSig: Uint8Array): Transaction => ({
  ...tx, inputs: tx.inputs.map((input, i) => i === index ? { ...input, scriptSig } : input),
});

for (const fixture of spends) {
  it(`verifies every real input of ${fixture.txid}`, () => {
    const tx = parse(fixture.rawHex);
    expect(txid(tx)).toBe(fixture.txid);
    for (const input of fixture.inputs) {
      const prev = parse(input.prevRawHex);
      expect(txid(prev)).toBe(input.prevTxid);
      expect(bytesToHex(tx.inputs[input.index]!.prevTxid.slice().reverse())).toBe(input.prevTxid);
      expect(tx.inputs[input.index]!.vout).toBe(input.prevVout);
      expect(verifyInput(tx, input.index, prev)).toEqual({ ok: true });
    }
  });
  it(`rejects changed outputs for every input of ${fixture.txid}`, () => {
    const tx = parse(fixture.rawHex);
    const changed = { ...tx, outputs: tx.outputs.map((o, i) => i === 0 ? { ...o, value: o.value + 1n } : o) };
    for (const input of fixture.inputs) {
      expect(verifyInput(changed, input.index, parse(input.prevRawHex))).toEqual({ ok: false, reason: FALSE_TOP });
    }
  });
}

it('rejects scriptSig moved between inputs and wrong previous transactions', () => {
  const fixture = spends[1]!;
  const tx = parse(fixture.rawHex);
  const changed = withScript(tx, 0, tx.inputs[1]!.scriptSig);
  expect(verifyInput(changed, 0, parse(fixture.inputs[0]!.prevRawHex)).ok).toBe(false);
  expect(verifyInput(tx, 0, parse(spends[0]!.inputs[0]!.prevRawHex))).toMatchObject({ ok: false, reason: expect.stringMatching(/previous transaction/i) });
});

it('rejects signatures after hash-type changes, key mismatches and malformed signatures', () => {
  const fixture = spends[1]!;
  const tx = parse(fixture.rawHex);
  const prev = parse(fixture.inputs[0]!.prevRawHex);
  const ops = parseScript(tx.inputs[0]!.scriptSig);
  const sig = ops[0]!; const pub = ops[1]!;
  if (sig.kind !== 'push' || pub.kind !== 'push') throw new Error('Expected fixture pushes');
  for (const hashType of [0, 2, 3, 0x81]) {
    const changed = sig.data.slice(); changed[changed.length - 1] = hashType;
    expect(verifyInput(withScript(tx, 0, concat(push(changed), push(pub.data))), 0, prev)).toMatchObject({ ok: false, reason: FALSE_TOP });
  }
  const otherKey = encodePoint(publicKeyFromPrivate(1n), false);
  expect(verifyInput(withScript(tx, 0, concat(push(sig.data), push(otherKey))), 0, prev)).toMatchObject({ ok: false, reason: 'Script failed an OP_EQUALVERIFY operation' });
  for (const script of [new Uint8Array(), hexToBytes('76'), hexToBytes('4c'), concat(push(sig.data), push(pub.data), hexToBytes('00')), concat(push(hexToBytes('0001')), push(pub.data)), concat(push(new Uint8Array()), push(pub.data))]) {
    expect(verifyInput(withScript(tx, 0, script), 0, prev)).toMatchObject({ ok: false, reason: expect.any(String) });
  }
  for (const index of [-1, 2, 0.5, NaN]) expect(verifyInput(tx, index, prev).ok).toBe(false);
});

it('implements SIGHASH_ALL preimage and ignores pushed separator bytes', () => {
  const tx = parse(spends[1]!.rawHex);
  const before = serializeTransaction(tx);
  const script = hexToBytes('01ab');
  const copy = { ...tx, inputs: tx.inputs.map((input, i) => ({ ...input, scriptSig: i === 1 ? script : new Uint8Array() })) };
  expect(legacySighash(tx, 1, script, 1)).toEqual(hash256(concat(serializeTransaction(copy), writeU32LE(1))));
  expect(serializeTransaction(tx)).toEqual(before);
  expect(legacySighash(tx, 0, hexToBytes('ab'), 1)).toEqual(legacySighash(tx, 0, new Uint8Array(), 1));
  expect(legacySighash(tx, 0, script, 2)).not.toEqual(legacySighash(tx, 0, script, 1));
  expect(() => legacySighash(tx, -1, script, 1)).toThrow(/index/i);
});

it('returns reasons for invalid vout, unsupported scripts and malformed SEC1 keys', () => {
  const fixture = spends[0]!;
  const tx = parse(fixture.rawHex);
  const prev = parse(fixture.inputs[0]!.prevRawHex);
  const truePrev = { ...prev, outputs: [{ value: 1n, scriptPubKey: hexToBytes('51') }] };
  const trueTx = { ...tx, inputs: [{ ...tx.inputs[0]!,
    prevTxid: hexToBytes(txid(truePrev)).reverse(), vout: 0 }] };
  expect(verifyInput(trueTx, 0, truePrev)).toEqual({ ok: true });
  expect(verifySpend(trueTx, 0, truePrev.outputs[0]!, { policy: true }))
    .toEqual({ ok: false, policyOnly: true, reason: 'Stack size must be exactly one after execution' });
  for (const vout of [-1, 0.5, prev.outputs.length]) {
    expect(verifyInput({ ...tx, inputs: [{ ...tx.inputs[0]!, vout }] }, 0, prev)).toMatchObject({ ok: false, reason: expect.stringMatching(/output index/i) });
  }
  for (const scriptPubKey of [concat(hexToBytes('21'), new Uint8Array(33), hexToBytes('ac'))]) {
    const changedPrev = { ...prev, outputs: [{ value: 1n, scriptPubKey }] };
    const changed = { ...tx, inputs: [{ ...tx.inputs[0]!, prevTxid: hexToBytes(txid(changedPrev)).reverse(), vout: 0 }] };
    expect(verifyInput(changed, 0, changedPrev)).toMatchObject({ ok: false, reason: FALSE_TOP });
  }
  expect(verifyInput(withScript(tx, 0, concat(tx.inputs[0]!.scriptSig, hexToBytes('00'))), 0, prev).ok).toBe(false);
});

it('accepts compressed SEC1 keys and nonminimal data pushes without changing templates', () => {
  const original = parse(spends[0]!.rawHex);
  const pubkey = encodePoint(publicKeyFromPrivate(7n));
  const scripts = [concat(push(pubkey), hexToBytes('ac')), concat(hexToBytes('76a914'), hash160(pubkey), hexToBytes('88ac'))];
  for (const [index, scriptPubKey] of scripts.entries()) {
    const prev = { ...original, outputs: [{ value: 10n, scriptPubKey }] };
    const tx = { ...original, inputs: [{ ...original.inputs[0]!, prevTxid: hexToBytes(txid(prev)).reverse(), vout: 0 }] };
    const sig = concat(encodeDER(sign(legacySighash(tx, 0, scriptPubKey, 1), 7n)), hexToBytes('01'));
    const sigPush = concat(new Uint8Array([0x4c, sig.length]), sig);
    const scriptSig = index === 0 ? sigPush : concat(sigPush, push(pubkey));
    expect(verifyInput(withScript(tx, 0, scriptSig), 0, prev)).toEqual({ ok: true });
  }
});

it('SIGHASH_ALL commits to other outpoints, sequences, locktime, version and output scripts', () => {
  const fixture = spends[1]!;
  const tx = parse(fixture.rawHex);
  const prev = parse(fixture.inputs[0]!.prevRawHex);
  const changes: Transaction[] = [
    { ...tx, version: tx.version + 1 }, { ...tx, locktime: tx.locktime + 1 },
    { ...tx, inputs: tx.inputs.map((input, i) => i === 1 ? { ...input, vout: input.vout + 1 } : input) },
    { ...tx, inputs: tx.inputs.map((input, i) => i === 1 ? { ...input, sequence: input.sequence - 1 } : input) },
    { ...tx, outputs: tx.outputs.map((output) => ({ ...output, scriptPubKey: hexToBytes('51') })) },
  ];
  for (const changed of changes) expect(verifyInput(changed, 0, prev)).toEqual({ ok: false, reason: FALSE_TOP });
});
