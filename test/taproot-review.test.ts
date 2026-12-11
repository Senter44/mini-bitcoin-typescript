import { expect, it } from 'vitest';
import { hexToBytes } from '../src/bytes.js';
import { N, mod } from '../src/field.js';
import { G, INFINITY, add, double, multiply } from '../src/point.js';
import type { Point } from '../src/point.js';
import { liftX, schnorrSign, schnorrVerify, xOnly } from '../src/schnorr.js';
import { isP2TR } from '../src/script.js';
import { dustThreshold } from '../src/sim/mempool.js';
import {
  checkTaprootCommitment, controlBlock, tapBranchHash, taprootTree, taprootTweak,
} from '../src/taproot.js';
import type { TapLeaf, TapTree } from '../src/taproot.js';

// Reviewer tests for milestone 11: each catches a planted bug that the original tests let through.
const key = xOnly(G);
const leaf = (script: string): TapLeaf => ({ script: hexToBytes(script) });
type Five = [TapLeaf, TapLeaf, TapLeaf, TapLeaf, TapLeaf];
const [a, b, c, d, e] = ['51', '52', '53', '54', '55'].map(leaf) as Five;

it('proves every leaf of left-deep and balanced trees, where sibling order matters', () => {
  // BIP 341's vectors only nest on the right, and the 128-level test repeats one leaf,
  // so a wrong sibling order inside a LEFT subtree went unnoticed.
  const shapes: TapTree[] = [[[a, b], c], [[[a, b], c], d], [[a, b], [c, d]], [[a, [b, c]], [d, e]]];
  for (const shape of shapes) {
    const tree = taprootTree(shape);
    const outputKey = taprootTweak(key, tree.root).outputKey;
    for (const proof of tree.leaves) {
      expect(proof.path.reduce(tapBranchHash, proof.hash)).toEqual(tree.root);
      const control = controlBlock(key, proof.leaf, proof.path);
      expect(checkTaprootCommitment(outputKey, proof.leaf.script, control).leafHash).toEqual(proof.hash);
    }
  }
});

it('keeps the fast Jacobian multiply equal to plain affine double-and-add', () => {
  // The reviewer's speed fix: the result must match the teaching add() and double() exactly.
  const affine = (k: bigint, q: Point): Point => {
    let scalar = mod(k, N), result: Point = INFINITY, addend = q;
    for (; scalar > 0n; scalar >>= 1n) {
      if (scalar & 1n) result = add(result, addend);
      addend = double(addend);
    }
    return result;
  };
  const other = double(G);
  const scalars = [0n, 1n, 2n, 3n, N - 1n, N, N + 1n, -1n, 2n ** 255n, 2n ** 256n - 1n,
    0x1234567890abcdefn ** 4n, -(0xfedcba9876543210n ** 3n)];
  for (const k of scalars) {
    expect(multiply(k, G)).toEqual(affine(k, G));
    expect(multiply(k, other)).toEqual(affine(k, other));
  }
  expect(multiply(5n, INFINITY)).toEqual(INFINITY);
});

it('treats only OP_1 plus a 32-byte push as Taproot, for detection and the 330-sat dust limit', () => {
  const program = new Uint8Array(32).fill(7);
  const taproot = new Uint8Array([0x51, 32, ...program]);
  const notPush = new Uint8Array([0x51, 33, ...program]);
  expect(isP2TR(taproot)).toBe(true);
  expect(dustThreshold(taproot)).toBe(330n);
  expect(isP2TR(notPush)).toBe(false);
  expect(dustThreshold(notPush)).toBe(0n);
});

it('rejects x-only keys of the wrong length even when the number itself is a valid x', () => {
  // A leading zero keeps the same number, so only the length check can catch it.
  const padded = new Uint8Array([0, ...key]);
  expect(() => liftX(padded)).toThrow('X must be 32 bytes');
  expect(() => taprootTweak(padded)).toThrow('X must be 32 bytes');
  const message = new Uint8Array(32);
  const signature = schnorrSign(message, 1n);
  expect(schnorrVerify(signature, message, key)).toBe(true);
  expect(schnorrVerify(signature, message, padded)).toBe(false);
});
