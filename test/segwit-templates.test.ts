import { expect, it } from 'vitest';
import {
  hexToBytes, concat, hash160, sha256, hash256, encodePoint, publicKeyFromPrivate, sign, encodeDER,
  verifySpend, segwitSighash, parseMultisig, witnessProgram, writeU32LE, writeU64LE, writeCompactSize,
} from '../src/index.js';
import type { Transaction } from '../src/index.js';
import { sample } from './segwit-fixtures.js';

const push = (bytes: Uint8Array) => concat(new Uint8Array([bytes.length]), bytes);
const key = encodePoint(publicKeyFromPrivate(7n));
const p2pk = concat(push(key), hexToBytes('ac'));
const multisig = concat(hexToBytes('51'), push(key), hexToBytes('51ae'));
const p2pkh = concat(hexToBytes('76a914'), hash160(key), hexToBytes('88ac'));

function signed(code: Uint8Array, hashType: number, wrapped: boolean, keyHash = false) {
  const original = sample('v0_p2wpkh').tx;
  const program = keyHash ? concat(hexToBytes('0014'), hash160(key))
    : concat(hexToBytes('0020'), sha256(code));
  const tx: Transaction = { ...original, inputs: [{ ...original.inputs[0]!,
    scriptSig: wrapped ? push(program) : new Uint8Array(), witness: [],
  }] };
  const signature = concat(encodeDER(sign(segwitSighash(tx, 0, code, 123n, hashType), 7n)),
    new Uint8Array([hashType]));
  const witness = keyHash ? [signature, key]
    : code === multisig ? [new Uint8Array(), signature, code] : [signature, code];
  return {
    tx: { ...tx, inputs: [{ ...tx.inputs[0]!, witness }] },
    prevout: { value: 123n, scriptPubKey: wrapped
      ? concat(hexToBytes('a914'), hash160(program), hexToBytes('87')) : program },
  };
}

for (const hashType of [1, 2, 3, 0x81, 0x82, 0x83]) {
  for (const wrapped of [false, true]) {
    for (const code of [p2pk, multisig, p2pkh]) {
      it(`verifies hash type ${hashType}, wrapped ${wrapped}, script ${code.length}`, () => {
        const { tx, prevout } = signed(code, hashType, wrapped, code === p2pkh);
        expect(verifySpend(tx, 0, prevout)).toEqual({ ok: true });
        expect(verifySpend(tx, 0, { ...prevout, value: 124n }).ok).toBe(false);
      });
    }
  }
}

it('handles SINGLE without a matching output using the full BIP 143 preimage', () => {
  const tx = { ...sample('v0_p2wpkh').tx, outputs: [] };
  const input = tx.inputs[0]!;
  const zero = new Uint8Array(32);
  const expected = hash256(concat(writeU32LE(tx.version), zero, zero, input.prevTxid,
    writeU32LE(input.vout), writeCompactSize(BigInt(p2pk.length)), p2pk, writeU64LE(123n),
    writeU32LE(input.sequence), zero, writeU32LE(tx.locktime), writeU32LE(0x83)));
  expect(segwitSighash(tx, 0, p2pk, 123n, 0x83)).toEqual(expected);
  expect(expected).not.toEqual(concat(hexToBytes('01'), new Uint8Array(31)));
  for (const hashType of [0, 4, 0x80, 0x84, 0x101]) {
    expect(segwitSighash(tx, 0, p2pk, 123n, hashType)).toHaveLength(32);
  }
  for (const index of [-1, NaN, 0.5, tx.inputs.length]) {
    expect(() => segwitSighash(tx, index, p2pk, 123n, 1)).toThrow(/index/i);
  }
  expect(() => segwitSighash(tx, 0, p2pk, -1n, 1)).toThrow(/range/i);
});

it('validates script templates, key counts, lengths and witness versions', () => {
  expect(parseMultisig(multisig)).toEqual({ m: 1, keys: [key] });
  const parsed = parseMultisig(multisig)!;
  parsed.keys[0]!.fill(0);
  expect(parsed.keys[0]).toEqual(key);
  const uncompressed = encodePoint(publicKeyFromPrivate(7n), false);
  expect(parseMultisig(concat(hexToBytes('51'), push(uncompressed), hexToBytes('51ae')))?.m).toBe(1);
  for (const script of ['00', '5151ae', '0051ae', '5251ae', '5161ae', '5151ac', '51010151ae']) {
    expect(parseMultisig(hexToBytes(script))).toBe(null);
  }
  expect(parseMultisig(concat(hexToBytes('51'), hexToBytes('51'), hexToBytes('51ae')))).toBe(null);
  for (const script of ['', '50020000', '61020000', '0001ff', '0003ffff']) {
    expect(witnessProgram(hexToBytes(script))).toBe(null);
  }
  expect(witnessProgram(hexToBytes('51020000'))?.version).toBe(1);
});

// Added by the reviewer: '5251ae' above has no keys, so it fails the key count before m > n matters.
it('rejects a 2-of-1 multisig script that has one real key', () => {
  const script = (m: string) => concat(hexToBytes(m), push(key), hexToBytes('51ae'));
  expect(parseMultisig(script('52'))).toBe(null);
  expect(parseMultisig(script('51'))).toEqual({ m: 1, keys: [key] });
});

it('executes general scripts and separates witness consensus from compressed-key relay policy', () => {
  const { tx, prevout } = signed(p2pk, 1, false);
  const coin = (scriptPubKey: Uint8Array) => ({ ...prevout, scriptPubKey });
  expect(verifySpend(tx, 0, coin(hexToBytes('51020000')))).toEqual({ ok: false,
    reason: 'Script evaluated without error but finished with a false/empty top stack element' });
  expect(verifySpend(tx, 0, coin(hexToBytes('51020101')))).toEqual({ ok: true });
  expect(verifySpend(tx, 0, coin(hexToBytes('51020101')), { policy: true })).toEqual({ ok: false,
    policyOnly: true, reason: 'Witness version reserved for soft-fork upgrades' });
  expect(verifySpend(tx, 0, coin(hexToBytes('00020000')))).toEqual({ ok: false,
    reason: 'Script evaluated without error but finished with a false/empty top stack element' });
  expect(verifySpend(tx, 0, coin(hexToBytes('00020101')))).toEqual({ ok: false,
    reason: 'Witness program has incorrect length' });
  const truth = hexToBytes('51');
  const extra = { ...tx, inputs: [{ ...tx.inputs[0]!, witness: [tx.inputs[0]!.witness[0]!, truth] }] };
  expect(verifySpend(extra, 0, coin(concat(hexToBytes('0020'), sha256(truth))))).toEqual({ ok: false,
    reason: 'Stack size must be exactly one after execution' });
  const code = concat(push(encodePoint(publicKeyFromPrivate(7n), false)), hexToBytes('ac'));
  const stale = { ...tx, inputs: [{ ...tx.inputs[0]!, witness: [tx.inputs[0]!.witness[0]!, code] }] };
  expect(verifySpend(stale, 0, coin(concat(hexToBytes('0020'), sha256(code))))).toEqual({ ok: false,
    reason: 'Script evaluated without error but finished with a false/empty top stack element' });
  const uncompressed = signed(code, 1, false);
  expect(verifySpend(uncompressed.tx, 0, uncompressed.prevout)).toEqual({ ok: true });
  expect(verifySpend(uncompressed.tx, 0, uncompressed.prevout, { policy: true })).toEqual({ ok: false,
    policyOnly: true, reason: 'Using non-compressed keys in segwit' });
  const legacy = { ...tx, inputs: [{ ...tx.inputs[0]!, scriptSig: push(truth), witness: [] }] };
  const redeem = coin(concat(hexToBytes('a914'), hash160(truth), hexToBytes('87')));
  expect(verifySpend(legacy, 0, redeem)).toEqual({ ok: true });
  expect(verifySpend(legacy, 0, redeem, { policy: true })).toEqual({ ok: true });
});
