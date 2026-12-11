import { encodeDER } from '../der.js';
import { sign } from '../ecdsa.js';
import { publicKeyFromPrivate } from '../keys.js';
import { xOnly } from '../schnorr.js';
import { taprootSighash } from '../sighash.js';
import { serializeTransaction } from '../transaction.js';
import type { Transaction, TxOutput } from '../transaction.js';
import { verifySpend } from '../verify-input.js';
import { concat } from '../writer.js';
import { acceptTransaction } from './chain.js';
import type { NodeState } from './chain.js';
import type { Spendable } from './utxo.js';
import type { TaprootPlan } from './taproot-data.js';
import { signTaprootKeyInput, signTaprootScriptInput, tapscriptSingleKey, withTaprootWitness }
  from './taproot-wallet.js';

export type TaprootCheck = Readonly<{
  name: string; ok: boolean; code: string; reason: string; unchanged: boolean;
}>;

function check(name: string, node: NodeState, tx: Transaction, coin: TxOutput): TaprootCheck {
  const response = acceptTransaction(node, serializeTransaction(tx));
  const detail = verifySpend(tx, 0, coin, { prevouts: [coin] });
  if (response.result.ok || detail.ok) throw new Error(`Taproot cheat unexpectedly accepted: ${name}`);
  return Object.freeze({ name, ok: false, code: response.result.code, reason: detail.reason,
    unchanged: response.node === node });
}

export function taprootChecks(
  node: NodeState, plan: TaprootPlan, coins: readonly Spendable[], transactions: readonly Transaction[],
): readonly TaprootCheck[] {
  const [key, backup, pair] = transactions as readonly [Transaction, Transaction, Transaction];
  const signature = key.inputs[0]!.witness[0]!;
  const flipped = signature.slice(); flipped[63] = flipped[63]! ^ 1;
  const wrong = { ...coins[0]!.coin, value: coins[0]!.coin.value + 1n };
  const wrongAmount = signTaprootKeyInput(key, 0, [wrong], plan.people.alice.key, plan.tree.root);
  const ecdsa = concat(encodeDER(sign(taprootSighash(key, 0, [coins[0]!.coin]), plan.people.alice.key)),
    new Uint8Array([1]));
  const invented = { script: tapscriptSingleKey(xOnly(publicKeyFromPrivate(plan.people.bob.key))) };
  const forged = signTaprootScriptInput(backup, 0, [coins[1]!.coin], invented,
    plan.controls[0]!, [plan.people.bob.key]);
  const pairWitness = pair.inputs[0]!.witness;
  const backupWitness = backup.inputs[0]!.witness;
  const attempts = [
    ['Flip the signature last bit', withTaprootWitness(key, 0, [flipped]), 0],
    ['Sign the wrong amount', wrongAmount, 0],
    ['Use an ECDSA signature', withTaprootWitness(key, 0, [ecdsa]), 0],
    ['Append DEFAULT byte', withTaprootWitness(key, 0, [concat(signature, new Uint8Array([0]))]), 0],
    ['Invent a Bob leaf', forged, 1],
    ['Omit Dave signature', withTaprootWitness(pair, 0, [new Uint8Array(), ...pairWitness.slice(1)]), 2],
    ['Cut the control block', withTaprootWitness(backup, 0,
      [...backupWitness.slice(0, -1), backupWitness.at(-1)!.slice(0, 64)]), 1],
  ] as const;
  // All probes use the same immutable post-101 snapshot, where all three coins remain unspent.
  return Object.freeze(attempts.map(([name, tx, index]) => check(name, node, tx, coins[index]!.coin)));
}
