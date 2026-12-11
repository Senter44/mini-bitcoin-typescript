import { addressToScriptPubKey, decodeAddress, p2trAddress, p2wpkhAddress } from '../address.js';
import { bigIntToBytes, bytesToHex } from '../bytes.js';
import { encodePoint, keyFromWords, publicKeyFromPrivate } from '../keys.js';
import { xOnly } from '../schnorr.js';
import { controlBlock, taprootTree, taprootTweak } from '../taproot.js';
import { serializeTransaction, serializeWithoutWitness, txid, vsize, weight } from '../transaction.js';
import type { Transaction } from '../transaction.js';
import { concat } from '../writer.js';
import { tip } from './chain.js';
import type { NodeState } from './chain.js';
import type { TaprootCheck } from './taproot-checks.js';
import { tapscriptSingleKey, tapscriptThreshold } from './taproot-wallet.js';
import type { TaprootPath } from './taproot-wallet.js';

const names = ['alice', 'backup', 'carol', 'dave', 'bob', 'miner'] as const;
type Name = typeof names[number];
type Person = Readonly<{ key: bigint; x: string; y: 'even' | 'odd'; address: string; script: Uint8Array }>;

function person(name: Name): Person {
  const key = keyFromWords(`taproot ${name}`);
  const pub = publicKeyFromPrivate(key);
  const address = p2wpkhAddress(encodePoint(pub), 'regtest');
  const script = addressToScriptPubKey(decodeAddress(address, 'regtest'));
  return Object.freeze({ key, x: bytesToHex(xOnly(pub)), y: pub.y & 1n ? 'odd' : 'even', address,
    get script() { return script.slice(); } });
}

export function taprootPlan() {
  const people = Object.freeze(Object.fromEntries(names.map(name => [name, person(name)])) as
    Readonly<Record<Name, Person>>);
  const pub = (name: Name) => xOnly(publicKeyFromPrivate(people[name].key));
  const tree = taprootTree([{ script: tapscriptSingleKey(pub('backup')) },
    { script: tapscriptThreshold([pub('carol'), pub('dave')], 2) }]);
  const internalKey = pub('alice');
  const output = taprootTweak(internalKey, tree.root);
  const address = p2trAddress(output.outputKey, 'regtest');
  const script = concat(new Uint8Array([0x51, 32]), output.outputKey);
  const controls = tree.leaves.map(l => controlBlock(internalKey, l.leaf, l.path));
  return Object.freeze({ people, tree, output, address, get script() { return script.slice(); },
    get controls() { return Object.freeze(controls.map(c => c.slice())); } });
}
export type TaprootPlan = ReturnType<typeof taprootPlan>;

export function taprootPaths(plan: TaprootPlan): readonly TaprootPath[] {
  const { people, tree, controls } = plan;
  const root = tree.root;
  return Object.freeze([
    Object.freeze({ kind: 'key', privateKey: people.alice.key, get root() { return root.slice(); } }),
    Object.freeze({ kind: 'script', leaf: tree.leaves[0]!.leaf,
      get control() { return controls[0]!.slice(); }, keys: Object.freeze([people.backup.key]) }),
    Object.freeze({ kind: 'script', leaf: tree.leaves[1]!.leaf,
      get control() { return controls[1]!.slice(); },
      keys: Object.freeze([people.carol.key, people.dave.key]) }),
  ] as const);
}

export type TaprootReveal = Readonly<{
  internalKey: 'hidden' | 'shown'; backup: 'hidden' | 'shown' | 'hash only';
  twoKeys: 'hidden' | 'shown' | 'hash only'; explanation: string;
}>;
export const TAPROOT_REVEALS: readonly TaprootReveal[] = Object.freeze([
  Object.freeze({ internalKey: 'hidden', backup: 'hidden', twoKeys: 'hidden',
    explanation: 'One signature; nobody learns that a tree exists.' }),
  Object.freeze({ internalKey: 'shown', backup: 'shown', twoKeys: 'hash only',
    explanation: "Backup script, Alice's internal key, and only the hash of Carol + Dave's leaf." }),
  Object.freeze({ internalKey: 'shown', backup: 'hash only', twoKeys: 'shown',
    explanation: "Carol + Dave's script, Alice's internal key, and only the hash of the backup leaf." }),
]);

export type TaprootPayment = Readonly<{
  txid: string; witness: readonly number[]; witnessBytes: number; weight: number; vsize: number;
  fee: string; received: string; height: number; blockHash: string;
}>;
export type TaprootSpend = TaprootPayment & Readonly<{ name: string; reveal: TaprootReveal }>;
export type TaprootFunding = TaprootPayment & Readonly<{ change: string }>;
export type TaprootComparison = Readonly<{
  txid: string; vsize: number; weight: number; witnessBytes: number; signatureLength: number;
}>;
export type TaprootStep = Readonly<{
  id: string; phase: string; milestone: boolean; summary: string; height: number; blockHash: string;
  keys: readonly Readonly<{ name: string; x: string; y: string }>[];
  tree: Readonly<{ leafHashes: readonly string[]; root: string; scriptBytes: readonly number[];
    controlBytes: readonly number[] }>;
  tweak: string; outputKey: string; parity: number; address: string; mainnetAddress: string;
  funding: TaprootFunding | null; spends: readonly TaprootSpend[];
  comparison: TaprootComparison | null; checks: readonly TaprootCheck[];
}>;
export type TaprootContext = Readonly<{
  plan: TaprootPlan; node: NodeState; funding: TaprootFunding | null; spends: readonly TaprootSpend[];
  comparison: TaprootComparison | null; checks: readonly TaprootCheck[];
}>;

export function taprootPayment(tx: Transaction, fee: bigint, node: NodeState): TaprootPayment {
  return Object.freeze({ txid: txid(tx), witness: Object.freeze(tx.inputs[0]!.witness.map(i => i.length)),
    witnessBytes: serializeTransaction(tx).length - serializeWithoutWitness(tx).length - 2,
    weight: weight(tx), vsize: vsize(tx), fee: String(fee), received: String(tx.outputs[0]!.value),
    height: tip(node).height, blockHash: node.tipHash });
}

export function taprootStep(
  ctx: TaprootContext, phase: string, summary: string, milestone = true,
): TaprootStep {
  const { plan } = ctx;
  const height = tip(ctx.node).height;
  return Object.freeze({ id: milestone ? phase : `setup-${height}`, phase, milestone, summary,
    height, blockHash: ctx.node.tipHash,
    keys: Object.freeze(names.map(name => Object.freeze({ name, x: plan.people[name].x,
      y: plan.people[name].y }))),
    tree: Object.freeze({ leafHashes: Object.freeze(plan.tree.leaves.map(l => bytesToHex(l.hash))),
      root: bytesToHex(plan.tree.root),
      scriptBytes: Object.freeze(plan.tree.leaves.map(l => l.leaf.script.length)),
      controlBytes: Object.freeze(plan.controls.map(c => c.length)) }),
    tweak: bytesToHex(bigIntToBytes(plan.output.tweak)), outputKey: bytesToHex(plan.output.outputKey),
    parity: plan.output.parity, address: plan.address,
    mainnetAddress: p2trAddress(plan.output.outputKey, 'mainnet'),
    funding: ctx.funding, spends: ctx.spends, comparison: ctx.comparison, checks: ctx.checks });
}
