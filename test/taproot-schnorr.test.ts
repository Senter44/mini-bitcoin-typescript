import { expect, it } from 'vitest';
import { bigIntToBytes, bytesToBigInt, hexToBytes } from '../src/bytes.js';
import { N, P } from '../src/field.js';
import { G, INFINITY, negate } from '../src/point.js';
import { publicKeyFromPrivate } from '../src/keys.js';
import { liftX, schnorrSign, schnorrVerify, xOnly } from '../src/schnorr.js';
import { fixture } from './taproot-fixtures.js';
import { sample, secp } from './helpers.js';

it.each(fixture.bip340)('BIP 340 vector $index: $comment', row => {
  const message = hexToBytes(row.message);
  const signature = hexToBytes(row.signature);
  const key = hexToBytes(row.publicKey);
  expect(schnorrVerify(signature, message, key)).toBe(row.valid);
  if (row.secretKey) {
    const secret = bytesToBigInt(hexToBytes(row.secretKey));
    expect(schnorrSign(message, secret, hexToBytes(row.auxRand))).toEqual(signature);
    expect(xOnly(publicKeyFromPrivate(secret))).toEqual(key);
  }
});

it.each(Array.from({ length: 100 }, (_, i) => i))('agrees with noble Schnorr sample %i', i => {
  const secret = bytesToBigInt(sample(`schnorr-key:${i}`)) % (N - 1n) + 1n;
  const message = sample(`schnorr-message:${i}`);
  const aux = sample(`schnorr-aux:${i}`);
  const key = secp.schnorr.getPublicKey(bigIntToBytes(secret));
  const ours = schnorrSign(message, secret, aux);
  expect(ours).toEqual(secp.schnorr.sign(message, bigIntToBytes(secret), aux));
  expect(schnorrVerify(ours, message, key)).toBe(secp.schnorr.verify(ours, message, key));
  const bad = ours.slice(); bad[63] = bad[63]! ^ 1;
  expect(schnorrVerify(bad, message, key)).toBe(false);
  expect(schnorrVerify(bad, message, key)).toBe(secp.schnorr.verify(bad, message, key));
});

it('lifts only canonical curve x coordinates and treats opposite points as one key', () => {
  expect(liftX(G.x)).toEqual(G);
  expect(liftX(xOnly(G))).toEqual(G);
  expect(xOnly(negate(G))).toEqual(xOnly(G));
  for (const x of [-1n, P, P + 1n, 0n]) expect(() => liftX(x)).toThrow(RangeError);
  expect(() => liftX(new Uint8Array(31))).toThrow(RangeError);
  expect(() => xOnly(INFINITY)).toThrow(RangeError);
  expect(() => xOnly({ infinity: false, x: 0n, y: 0n })).toThrow(RangeError);
});

it('validates secret/aux lengths and never throws while verifying malformed signatures', () => {
  const message = new Uint8Array();
  for (const key of [0n, -1n, N]) expect(() => schnorrSign(message, key)).toThrow(RangeError);
  expect(() => schnorrSign(message, 1n, new Uint8Array(31))).toThrow(RangeError);
  expect(schnorrSign(message, 1n)).toEqual(schnorrSign(message, N - 1n));
  for (const length of [0, 63, 65]) {
    expect(schnorrVerify(new Uint8Array(length), message, xOnly(G))).toBe(false);
  }
  expect(schnorrVerify(new Uint8Array(64), message, new Uint8Array(31))).toBe(false);
});
