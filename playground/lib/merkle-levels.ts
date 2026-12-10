import { merkleRoot } from '../../src/index.js';

export type MerkleNode = Readonly<{
  hash: Uint8Array;
  duplicate: boolean;
}>;

function node(bytes: Uint8Array, duplicate = false): MerkleNode {
  const owned = bytes.slice();

  return Object.freeze({
    get hash() {
      return owned.slice();
    },

    duplicate
  });
}

/** Includes the copied partner on each odd level; the singleton root is never copied. */
export function merkleLevels(leaves: readonly Uint8Array[]): readonly (readonly MerkleNode[])[] {
  if (leaves.length === 0 || leaves.some(hash => hash.length !== 32))
    throw new RangeError('Expected nonempty 32-byte leaves');

  const levels: (readonly MerkleNode[])[] = [];
  let current = leaves.map(hash => node(hash));

  while (current.length > 1) {
    if (current.length % 2)
      current.push(node(current.at(-1)!.hash, true));

    levels.push(Object.freeze(current));
    const next: MerkleNode[] = [];

    for (let i = 0; i < current.length; i += 2)
      next.push(node(merkleRoot([current[i]!.hash, current[i + 1]!.hash])));

    current = next;
  }

  levels.push(Object.freeze(current));
  return Object.freeze(levels);
}
