import { readFileSync } from 'node:fs';
import { hexToBytes } from '../src/bytes.js';
import type { TapTree } from '../src/taproot.js';

type JsonTree = { id: number; script: string; leafVersion: number } | [JsonTree, JsonTree];
type OutputVector = {
  given: { internalPubkey: string; scriptTree: JsonTree | null };
  intermediary: { leafHashes?: string[]; merkleRoot: string | null; tweak: string; tweakedPubkey: string };
  expected: { scriptPubKey: string; bip350Address: string; scriptPathControlBlocks?: string[] };
};
type InputVector = {
  txinIndex: number; internalPrivkey: string; merkleRoot: string | null; hashType: number;
  internalPubkey: string; tweak: string; tweakedPrivkey: string; sigMsg: string; sigHash: string;
  witness: string[];
};
type Fixture = {
  bip340: { index: number; secretKey: string; publicKey: string; auxRand: string;
    message: string; signature: string; valid: boolean; comment: string }[];
  bip341: { scriptPubKey: OutputVector[]; keyPathSpending: {
    rawUnsignedTx: string; utxosSpent: { scriptPubKey: string; amountSats: number }[];
    inputSpending: InputVector[]; fullySignedTx: string;
  } };
  mainnet: { txid: string; height: number; rawHex: string; weight: number;
    prevouts: { scriptPubKey: string; value: number }[] }[];
};
export const fixture: Fixture = JSON.parse(readFileSync(
  new URL('./fixtures/taproot.json', import.meta.url), 'utf8'));
export function treeFromJson(tree: JsonTree): TapTree {
  return Array.isArray(tree) ? [treeFromJson(tree[0]), treeFromJson(tree[1])]
    : { script: hexToBytes(tree.script), leafVersion: tree.leafVersion };
}
export const spending = fixture.bip341.keyPathSpending;
export const spent = spending.utxosSpent.map(o => ({
  value: BigInt(o.amountSats), scriptPubKey: hexToBytes(o.scriptPubKey),
}));
