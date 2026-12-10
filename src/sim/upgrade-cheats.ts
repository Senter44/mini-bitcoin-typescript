import { acceptBlock, acceptTransaction } from './chain.js';
import type { NodeState } from './chain.js';
import { buildBlockTemplate, mineBlock } from './miner.js';
import type { UpgradeCheat } from './upgrade-data.js';

function cheat(name: string, target: string, node: NodeState, raw: Uint8Array, block = false): UpgradeCheat {
  const response = block ? acceptBlock(node, raw) : acceptTransaction(node, raw);
  return Object.freeze({ name, target, code: response.result.ok ? 'accepted' : response.result.code,
    unchanged: response.node === node });
}

export function upgradeCheats(
  early: NodeState, modern: NodeState, legacy: NodeState, payoutScript: Uint8Array,
  payment: Uint8Array, theft: Uint8Array, paymentBlock: Uint8Array,
): readonly UpgradeCheat[] {
  const template = buildBlockTemplate(early, { payoutScript });
  const premature = mineBlock({ ...template, witness: true });
  return Object.freeze([
    cheat('Witness block before activation', 'N1 at 60', early, premature, true),
    cheat('Witness payment before activation', 'N1 at 60', early, payment),
    cheat('Steal through new software', 'N1', modern, theft),
    cheat('Steal through old software', 'N3', legacy, theft),
    cheat('Send witness bytes to old software', 'N3', legacy, paymentBlock, true),
  ]);
}
