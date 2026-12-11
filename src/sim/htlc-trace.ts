import { bytesToHex, hexToBytes } from '../bytes.js';
import { transactionChecker } from '../interpreter/checker.js';
import { evalScript } from '../interpreter/eval.js';
import type { TraceStep } from '../interpreter/eval.js';
import type { ScriptResult } from '../interpreter/errors.js';
import { blockFlags, relayFlags } from '../interpreter/flags.js';
import { castToBool } from '../interpreter/number.js';
import { txid, wtxid } from '../transaction.js';
import type { Transaction } from '../transaction.js';
import type { HtlcContract } from './htlc-plan.js';

export type HtlcSample = Readonly<{
  name: string; txid: string; wtxid: string; script: string; witness: readonly string[];
  trace: readonly TraceStep[]; result: ScriptResult;
}>;
export function htlcTrace(name: string, tx: Transaction, contract: HtlcContract, policy = true): HtlcSample {
  const trace: TraceStep[] = [];
  const witness = tx.inputs[0]!.witness;
  const checked = evalScript(witness.slice(0, -1), hexToBytes(contract.script),
    policy ? relayFlags() : blockFlags(), transactionChecker(tx, 0, BigInt(contract.amount)),
    'WITNESS_V0', {}, step => trace.push(step));
  const result: ScriptResult = !checked.ok ? { ok: false, error: checked.error }
    : checked.stack.length !== 1 ? { ok: false, error: 'CLEANSTACK' }
      : !castToBool(checked.stack[0]!) ? { ok: false, error: 'EVAL_FALSE' } : { ok: true };
  return Object.freeze({ name, txid: txid(tx), wtxid: wtxid(tx), script: contract.script,
    witness: Object.freeze(witness.map(bytesToHex)), trace: Object.freeze(trace),
    result: Object.freeze(result) });
}
