import { bytesToBigInt, bytesToHex } from './bytes.js';
import { N, mod } from './field.js';
import { publicKeyFromPrivate } from './keys.js';
import { G, add, multiply } from './point.js';
import { liftX, taggedHash, xOnly } from './schnorr.js';
import { concat, writeCompactSize } from './writer.js';

export const TAPSCRIPT_LEAF_VERSION = 0xc0;
export type TapLeaf = Readonly<{ script: Uint8Array; leafVersion?: number }>;
export type TapTree = TapLeaf | readonly [TapTree, TapTree];
export type TapLeafProof = Readonly<{ leaf: TapLeaf; hash: Uint8Array; path: readonly Uint8Array[] }>;
export type TaprootTree = Readonly<{ root: Uint8Array; leaves: readonly TapLeafProof[] }>;

function versionOf(leaf: TapLeaf): number {
  const version = leaf.leafVersion ?? TAPSCRIPT_LEAF_VERSION;
  if (!Number.isInteger(version) || version < 0 || version > 254 || (version & 1)) {
    throw new RangeError('Leaf version must be an even byte');
  }
  return version;
}

export function tapLeafHash(leaf: TapLeaf): Uint8Array {
  return taggedHash('TapLeaf', new Uint8Array([versionOf(leaf)]),
    writeCompactSize(BigInt(leaf.script.length)), leaf.script);
}

export function tapBranchHash(a: Uint8Array, b: Uint8Array): Uint8Array {
  if (a.length !== 32 || b.length !== 32) throw new RangeError('Branch hashes must be 32 bytes');
  // Fixed-width hex has exactly the same lexicographic order as the original bytes.
  return bytesToHex(a) < bytesToHex(b) ? taggedHash('TapBranch', a, b) : taggedHash('TapBranch', b, a);
}

function proof(leaf: TapLeaf, hash: Uint8Array, path: readonly Uint8Array[]): TapLeafProof {
  const script = leaf.script.slice();
  const ownedHash = hash.slice();
  const ownedPath = path.map(p => p.slice());
  return Object.freeze({ leaf: Object.freeze({ leafVersion: versionOf(leaf),
    get script() { return script.slice(); } }), get hash() { return ownedHash.slice(); },
  get path() { return Object.freeze(ownedPath.map(p => p.slice())); } });
}

function walk(tree: TapTree, depth: number): TaprootTree {
  if (depth > 128) throw new RangeError('Taproot tree exceeds 128 branches');
  if ('script' in tree) {
    const hash = tapLeafHash(tree);
    return Object.freeze({ get root() { return hash.slice(); },
      leaves: Object.freeze([proof(tree, hash, [])]) });
  }
  const left = walk(tree[0], depth + 1);
  const right = walk(tree[1], depth + 1);
  const root = tapBranchHash(left.root, right.root);
  // Preserve leaf order; append each sibling AFTER the child's path, going leaf upward.
  const leaves = [...left.leaves.map(l => proof(l.leaf, l.hash, [...l.path, right.root])),
    ...right.leaves.map(l => proof(l.leaf, l.hash, [...l.path, left.root]))];
  return Object.freeze({ get root() { return root.slice(); }, leaves: Object.freeze(leaves) });
}

export function taprootTree(tree: TapTree): TaprootTree { return walk(tree, 0); }

export function taprootTweak(internalKey: Uint8Array, root?: Uint8Array) {
  const internal = liftX(internalKey);
  if (root !== undefined && root.length !== 32) throw new RangeError('Merkle root must be 32 bytes');
  const tweak = bytesToBigInt(taggedHash('TapTweak', internalKey, root ?? new Uint8Array()));
  if (tweak >= N) throw new RangeError('Taproot tweak must be less than N');
  const output = add(internal, multiply(tweak, G));
  if (output.infinity) throw new RangeError('Taproot output is infinity');
  const outputKey = xOnly(output);
  return Object.freeze({ tweak, parity: Number(output.y & 1n),
    get outputKey() { return outputKey.slice(); } });
}

export function taprootPrivateKey(privateKey: bigint, root?: Uint8Array): bigint {
  const pub = publicKeyFromPrivate(privateKey);
  const { tweak } = taprootTweak(xOnly(pub), root);
  const d = pub.y & 1n ? N - privateKey : privateKey;
  // Do not normalize Q here: Schnorr signing fixes the tweaked point's parity itself.
  return mod(d + tweak, N);
}

export function controlBlock(
  internalKey: Uint8Array, leaf: TapLeaf, path: readonly Uint8Array[],
): Uint8Array {
  if (path.length > 128) throw new RangeError('Taproot path exceeds 128 branches');
  const root = path.reduce(tapBranchHash, tapLeafHash(leaf));
  const { parity } = taprootTweak(internalKey, root);
  return concat(new Uint8Array([versionOf(leaf) | parity]), internalKey, ...path);
}

export function checkTaprootCommitment(outputKey: Uint8Array, script: Uint8Array, control: Uint8Array) {
  if (control.length < 33 || control.length > 33 + 32 * 128 || (control.length - 33) % 32 !== 0) {
    throw new Error('Invalid Taproot control block size');
  }
  const leafVersion = control[0]! & 0xfe;
  const leafHash = tapLeafHash({ script, leafVersion });
  let root = leafHash;
  for (let i = 33; i < control.length; i += 32) root = tapBranchHash(root, control.slice(i, i + 32));
  try {
    const output = taprootTweak(control.slice(1, 33), root);
    // The low control bit is Q's parity, not part of the leaf version.
    if (bytesToHex(output.outputKey) !== bytesToHex(outputKey) || output.parity !== (control[0]! & 1)) {
      throw new Error('Commitment mismatch');
    }
  } catch { throw new Error('Witness program hash mismatch'); }
  return Object.freeze({ leafVersion, get leafHash() { return leafHash.slice(); } });
}
