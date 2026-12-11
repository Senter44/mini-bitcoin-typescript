import { serializeTransaction } from '../transaction.js';
import type { Transaction } from '../transaction.js';
import { verifySpend } from '../verify-input.js';
import { acceptBlock, acceptTransaction, tip } from './chain.js';
import type { NodeState } from './chain.js';
import { parentMtp } from './clock.js';
import { buildBlockTemplate, mineBlock } from './miner.js';
import { outpointKey } from './utxo.js';
import { timelockPayment } from './timelock-data.js';
import type { TimelockPayment } from './timelock-data.js';

export type TimelockTry = Readonly<{
  label: string; height: number; mtp: number; ok: boolean; code: string; reason: string;
  detail: string | null; payment: TimelockPayment;
}>;

/** Each probe discards the returned snapshot, even when accepted. */
export function timelockTry(
  label: string, node: NodeState, tx: Transaction, fee: bigint, payoutScript?: Uint8Array,
): TimelockTry {
  const response = payoutScript ? acceptBlock(node, mineBlock({ ...buildBlockTemplate(node, { payoutScript }),
    transactions: [tx], fees: fee })) : acceptTransaction(node, serializeTransaction(tx));
  const result = response.result;
  let detail: string | null = null;
  if (!result.ok && result.code === 'script-verify-failed') {
    const prevouts = tx.inputs.map(i => tip(node).utxos.get(outpointKey(i))!);
    for (let i = 0; i < prevouts.length; i++) {
      const verified = verifySpend(tx, i, prevouts[i]!, { prevouts });
      if (!verified.ok) { detail = verified.reason; break; }
    }
  }
  return Object.freeze({ label, height: tip(node).height, mtp: parentMtp(node, node.tipHash),
    ok: result.ok, code: result.ok ? 'accepted' : result.code,
    reason: result.ok ? 'Accepted on a disposable snapshot.' : result.reason, detail,
    payment: timelockPayment(label, tx, fee) });
}
