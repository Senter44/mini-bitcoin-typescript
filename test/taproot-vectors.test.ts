import { expect, it } from 'vitest';
import { bigIntToBytes, bytesToBigInt, bytesToHex, hexToBytes } from '../src/bytes.js';
import { addressToScriptPubKey, decodeAddress, p2trAddress } from '../src/address.js';
import { schnorrSign } from '../src/schnorr.js';
import { taprootSigMsg, taprootSighash } from '../src/sighash.js';
import { parseTransaction, serializeTransaction, txid, weight } from '../src/transaction.js';
import { verifySpend } from '../src/verify-input.js';
import { checkTaprootCommitment, controlBlock, taprootPrivateKey, taprootTree,
  taprootTweak } from '../src/taproot.js';
import { fixture, spending, spent, treeFromJson } from './taproot-fixtures.js';

it.each(fixture.bip341.scriptPubKey)('reproduces BIP 341 output $expected.bip350Address', row => {
  const key = hexToBytes(row.given.internalPubkey);
  const tree = row.given.scriptTree ? taprootTree(treeFromJson(row.given.scriptTree)) : undefined;
  expect(tree ? bytesToHex(tree.root) : null).toBe(row.intermediary.merkleRoot);
  expect(tree?.leaves.map(l => bytesToHex(l.hash))).toEqual(row.intermediary.leafHashes);
  const output = taprootTweak(key, tree?.root);
  expect(bytesToHex(bigIntToBytes(output.tweak))).toBe(row.intermediary.tweak);
  expect(bytesToHex(output.outputKey)).toBe(row.intermediary.tweakedPubkey);
  expect(p2trAddress(output.outputKey, 'mainnet')).toBe(row.expected.bip350Address);
  expect(bytesToHex(addressToScriptPubKey(decodeAddress(row.expected.bip350Address, 'mainnet'))))
    .toBe(row.expected.scriptPubKey);
  tree?.leaves.forEach((leaf, i) => {
    const control = controlBlock(key, leaf.leaf, leaf.path);
    expect(bytesToHex(control)).toBe(row.expected.scriptPathControlBlocks![i]);
    expect(checkTaprootCommitment(output.outputKey, leaf.leaf.script, control).leafHash).toEqual(leaf.hash);
  });
});

it.each(spending.inputSpending)('reproduces BIP 341 input $txinIndex with hash type $hashType', row => {
  const tx = parseTransaction(hexToBytes(spending.rawUnsignedTx)).tx;
  const root = row.merkleRoot === null ? undefined : hexToBytes(row.merkleRoot);
  const secret = taprootPrivateKey(bytesToBigInt(hexToBytes(row.internalPrivkey)), root);
  expect(bytesToHex(bigIntToBytes(secret))).toBe(row.tweakedPrivkey);
  expect(bytesToHex(taprootSigMsg(tx, row.txinIndex, spent, row.hashType))).toBe(row.sigMsg);
  const digest = taprootSighash(tx, row.txinIndex, spent, row.hashType);
  expect(bytesToHex(digest)).toBe(row.sigHash);
  const signature = bytesToHex(schnorrSign(digest, secret));
  expect(signature + (row.hashType ? row.hashType.toString(16).padStart(2, '0') : ''))
    .toBe(row.witness[0]);
});

it('verifies all nine signed BIP 341 inputs, including legacy and SegWit v0', () => {
  const tx = parseTransaction(hexToBytes(spending.fullySignedTx)).tx;
  tx.inputs.forEach((_, i) => expect(verifySpend(tx, i, spent[i]!, { prevouts: spent }))
    .toEqual({ ok: true }));
});

it.each(fixture.mainnet)('verifies and roundtrips mainnet $txid from block 709635', row => {
  const tx = parseTransaction(hexToBytes(row.rawHex)).tx;
  const prevouts = row.prevouts.map(o => ({ value: BigInt(o.value),
    scriptPubKey: hexToBytes(o.scriptPubKey) }));
  expect(txid(tx)).toBe(row.txid);
  expect(weight(tx)).toBe(row.weight);
  expect(bytesToHex(serializeTransaction(tx))).toBe(row.rawHex);
  tx.inputs.forEach((_, i) => expect(verifySpend(tx, i, prevouts[i]!, { prevouts })).toEqual({ ok: true }));
  for (let changed = 0; changed < prevouts.length; changed++) {
    const wrong = prevouts.map((o, j) => ({ ...o, value: o.value + (j === changed ? 1n : 0n) }));
    tx.inputs.forEach((_, i) => expect(verifySpend(tx, i, wrong[i]!, { prevouts: wrong }))
      .toEqual({ ok: false, reason: 'Invalid Schnorr signature' }));
  }
});
