import { expect, it, vi } from 'vitest';
import { bigIntToBytes, bytesToHex, hexToBytes } from '../src/bytes.js';
import { p2trAddress } from '../src/address.js';
import { N } from '../src/field.js';
import * as hashing from '../src/hash.js';
import { G, negate } from '../src/point.js';
import { publicKeyFromPrivate } from '../src/keys.js';
import { schnorrSign, xOnly } from '../src/schnorr.js';
import { controlBlock, checkTaprootCommitment, tapBranchHash, tapLeafHash,
  taprootPrivateKey, taprootTree, taprootTweak } from '../src/taproot.js';
import type { TapTree } from '../src/taproot.js';

const key = xOnly(G);
const leaf = { script: hexToBytes('51') };

it('sorts branches, walks proofs upward, and owns immutable copies of tree data', () => {
  const script = hexToBytes('20' + bytesToHex(key) + 'ac');
  const tree = taprootTree([{ script }, [leaf, { script: hexToBytes('52') }]]);
  const saved = tree.root;
  const expectedLeaf = tapLeafHash({ script });
  script.fill(0);
  tree.root.fill(0); tree.leaves[0]!.hash.fill(0); tree.leaves[0]!.leaf.script.fill(0);
  tree.leaves[0]!.path[0]!.fill(0);
  expect(tree.root).toEqual(saved);
  expect(tree.leaves[0]!.hash).toEqual(expectedLeaf);
  const output = taprootTweak(key, tree.root);
  const savedKey = output.outputKey; output.outputKey.fill(0);
  expect(output.outputKey).toEqual(savedKey);
  for (const l of tree.leaves) {
    expect(l.path.reduce(tapBranchHash, l.hash)).toEqual(saved);
    const c = controlBlock(key, l.leaf, l.path);
    expect(checkTaprootCommitment(savedKey, l.leaf.script, c).leafHash).toEqual(l.hash);
    expect(Object.isFrozen(l.leaf)).toBe(true);
  }
  expect(tapBranchHash(tree.leaves[0]!.hash, tree.leaves[1]!.hash))
    .toEqual(tapBranchHash(tree.leaves[1]!.hash, tree.leaves[0]!.hash));
  expect(tapBranchHash(saved, saved)).toHaveLength(32);
});

it('bounds tree depth, path size, leaf versions, roots and output address keys', () => {
  for (const leafVersion of [-2, 1, 255, 256, 0.5, NaN]) {
    expect(() => tapLeafHash({ ...leaf, leafVersion })).toThrow(RangeError);
  }
  expect(() => taprootTweak(key, new Uint8Array())).toThrow(RangeError);
  for (const pair of [[new Uint8Array(31), key], [key, new Uint8Array(33)]]) {
    expect(() => tapBranchHash(pair[0]!, pair[1]!)).toThrow(RangeError);
  }
  expect(() => p2trAddress(new Uint8Array(31), 'regtest')).toThrow(RangeError);
  let tree: TapTree = leaf;
  for (let i = 0; i < 128; i++) tree = [tree, leaf];
  const deep = taprootTree(tree);
  expect(deep.leaves[0]!.path).toHaveLength(128);
  const c = controlBlock(key, leaf, deep.leaves[0]!.path);
  expect(c).toHaveLength(4129);
  expect(checkTaprootCommitment(taprootTweak(key, deep.root).outputKey, leaf.script, c).leafHash)
    .toEqual(tapLeafHash(leaf));
  expect(() => taprootTree([tree, leaf])).toThrow(RangeError);
  expect(() => controlBlock(key, leaf, Array.from({ length: 129 }, () => key))).toThrow(RangeError);
});

it('normalizes odd internal keys once and lets Schnorr normalize the output parity', () => {
  expect(xOnly(negate(G))).toEqual(key);
  expect(taprootPrivateKey(N - 1n)).toBe(taprootPrivateKey(1n));
  for (const secret of [1n, 2n, 3n, N - 1n]) {
    const tweak = taprootTweak(xOnly(publicKeyFromPrivate(secret)));
    expect(xOnly(publicKeyFromPrivate(taprootPrivateKey(secret)))).toEqual(tweak.outputKey);
  }
});

it('rejects astronomically rare invalid tweaks and zero nonces without reducing them silently', () => {
  const spy = vi.spyOn(hashing, 'sha256');
  try {
    spy.mockReturnValue(bigIntToBytes(N));
    expect(() => taprootTweak(key)).toThrow(/less than N/);
    const control = new Uint8Array([0xc0, ...key]);
    expect(() => checkTaprootCommitment(key, leaf.script, control)).toThrow('Witness program hash mismatch');
    spy.mockReturnValue(bigIntToBytes(N - 1n));
    expect(() => taprootTweak(key)).toThrow(/infinity/);
    spy.mockReturnValue(new Uint8Array(32));
    expect(() => schnorrSign(new Uint8Array(), 1n)).toThrow(/nonce is zero/);
  } finally { spy.mockRestore(); }
});
