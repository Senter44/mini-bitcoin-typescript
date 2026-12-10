import { describe, expect, it } from 'vitest';
import { verify as nobleVerify } from '@noble/secp256k1';
import {
  SIM_PARAMS, MAX_MONEY, subsidy, encodeHeight, buildCoinbase, UtxoSet, applyTransaction,
  coinsFor, estimateVsize, buildPayment, signPayment, signP2wpkhInput, keyFromWords,
  publicKeyFromPrivate, encodePoint, hash160, bytesToHex, hexToBytes, txid, verifySpend,
  vsize, decodeDER, bigIntToBytes, concat, segwitSighash, checkTransaction,
} from '../src/index.js';
import type { Coin, Spendable } from '../src/index.js';
import { fixture, parse } from './segwit-fixtures.js';

const key = keyFromWords('alice');
const pub = encodePoint(publicKeyFromPrivate(key));
const script = concat(new Uint8Array([0, 20]), hash160(pub));
const coin: Coin = { value: 1_000_000n, scriptPubKey: script, height: 1, coinbase: false, order: 0 };
const coins: Spendable[] = [{ outpoint: `${'01'.repeat(32)}:0`, coin }];
const options = { amount: 300_000n, rate: 7n, payeeScript: script, changeScript: script };

describe('simulation money and heights', () => {
  it.each([[0, 5_000_000_000n], [209999, 5_000_000_000n], [210000, 2_500_000_000n],
    [840000, 312_500_000n], [32 * 210000, 1n], [33 * 210000, 0n], [64 * 210000, 0n],
    [65 * 210000, 0n]])('subsidy at %i', (height, value) => {
    expect(subsidy(height, SIM_PARAMS)).toBe(value);
  });
  it('sums the full supply with BigInt', () => {
    let sum = 0n;
    for (let h = 0; h < 64; h++) sum += subsidy(h * 210000, SIM_PARAMS) * 210000n;
    expect(sum).toBe(2_099_999_997_690_000n);
    expect(MAX_MONEY).toBe(2_100_000_000_000_000n);
  });
  it.each([[0, '00'], [1, '51'], [16, '60'], [17, '0111'], [128, '028000'],
    [256, '020001'], [840000, '0340d10c']])('encodes BIP 34 height %i', (h, hex) => {
    expect(bytesToHex(encodeHeight(h))).toBe(hex);
  });
  it('makes distinct coinbases at consecutive heights', () => {
    const make = (height: number) => buildCoinbase({ height, value: 5_000_000_000n,
      payoutScript: script, extraNonce: 0, witnessCommitment: new Uint8Array(32) });
    expect(txid(make(1))).not.toBe(txid(make(2)));
    expect(make(1).inputs[0]!.scriptSig.length).toBeGreaterThanOrEqual(2);
  });
});

describe('P2WPKH wallet', () => {
  it.each([[1, 1, 110], [1, 2, 141], [2, 2, 209], [3, 2, 277]])(
    'estimates %i inputs, %i outputs', (i, o, expected) => expect(estimateVsize(i, o)).toBe(expected),
  );
  it('builds the page example, signs, and commits to the coin value', () => {
    const payment = buildPayment(coins, options);
    expect(payment.fee).toBe(987n);
    expect(payment.change).toBe(699013n);
    const signed = signPayment(payment, key);
    expect(vsize(signed)).toBeLessThanOrEqual(141);
    expect(verifySpend(signed, 0, coin)).toEqual({ ok: true });
    expect(verifySpend(signed, 0, { ...coin, value: coin.value + 1n }).ok).toBe(false);
    const signature = decodeDER(signed.inputs[0]!.witness[0]!.slice(0, -1));
    const code = concat(hexToBytes('76a914'), hash160(pub), hexToBytes('88ac'));
    const digest = segwitSighash(signed, 0, code, coin.value, 1);
    expect(nobleVerify(concat(bigIntToBytes(signature.r), bigIntToBytes(signature.s)), digest, pub,
      { prehash: false })).toBe(true);
  });
  it('drops dust change into the fee', () => {
    const second = { outpoint: `${'02'.repeat(32)}:0`, coin: { ...coin, value: 400000n } };
    const payment = buildPayment([...coins, second], { ...options, amount: 1390000n, rate: 47n });
    expect(payment.tx.outputs).toHaveLength(1);
    expect(payment.fee).toBe(10000n);
    expect(payment.change).toBe(0n);
  });
  it('rejects insufficient funds and a key that does not own the coin', () => {
    expect(() => buildPayment(coins, { ...options, amount: 1000000n })).toThrow('insufficient funds');
    expect(() => signPayment(buildPayment(coins, options), 1n)).toThrow(/key/i);
  });
  it('reproduces the published BIP 143 witness byte for byte', () => {
    const example = fixture.bip143[0]!;
    const signed = parse(example.signedTx);
    const privateKey = BigInt('0x619c335025c7f4012e556c2a58b2506e30b8511b53ade95ea316fd8c3286feb9');
    const prevout = { ...coin, value: 600000000n,
      scriptPubKey: hexToBytes('00141d0f172a0ecb48aee1be1f2687d2963ae33f71a1') };
    const result = signP2wpkhInput(parse(example.unsignedTx), 1, prevout, privateKey);
    expect(result.inputs[1]!.witness.map(bytesToHex)).toEqual(signed.inputs[1]!.witness.map(bytesToHex));
  });
});

describe('immutable coin snapshots', () => {
  it('spends once, rejects missing and duplicate inputs, and preserves the parent', () => {
    const set = new UtxoSet(coins.map(c => [c.outpoint, c.coin]));
    const tx = signPayment(buildPayment(coins, options), key);
    const result = applyTransaction(set, tx, 2);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.reason);
    expect(set.size).toBe(1);
    expect(result.set.has(coins[0]!.outpoint)).toBe(false);
    expect(coinsFor(result.set, script)).toHaveLength(2);
    expect(applyTransaction(result.set, tx, 2)).toMatchObject({
      ok: false, code: 'bad-txns-inputs-missingorspent',
    });
    expect(checkTransaction({ ...tx, inputs: [...tx.inputs, ...tx.inputs] })).toMatchObject({
      ok: false, code: 'bad-txns-inputs-duplicate',
    });
    const read = set.get(coins[0]!.outpoint)!;
    read.scriptPubKey.fill(255);
    expect(bytesToHex(set.get(coins[0]!.outpoint)!.scriptPubKey)).toBe(bytesToHex(script));
  });
});
