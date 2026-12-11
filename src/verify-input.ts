import { bytesToHex } from './bytes.js';
import { isP2TR } from './script.js';
import { transactionChecker } from './interpreter/checker.js';
import { blockFlags, relayFlags, FLAGS } from './interpreter/flags.js';
import { scriptErrorText } from './interpreter/errors.js';
import { verifyScript } from './interpreter/verify.js';
import { txid } from './transaction.js';
import type { Transaction, TxOutput } from './transaction.js';

export type InputVerification = Readonly<{ ok: true }>
  | Readonly<{ ok: false; reason: string; policyOnly?: true }>;
export type SpendOptions = Readonly<{
  witness?: boolean; prevouts?: readonly TxOutput[]; flags?: number; policy?: boolean;
}>;
function failure(error: unknown): InputVerification {
  return { ok: false, reason: error instanceof Error ? error.message : 'Invalid input data' };
}
/** Verify arbitrary Script; availability, finality and BIP 68 belong to the simulator. */
export function verifySpend(
  tx: Transaction, inputIndex: number, prevout: TxOutput, options: SpendOptions = {},
): InputVerification {
  try {
    if (!Number.isInteger(inputIndex) || inputIndex < 0 || inputIndex >= tx.inputs.length) {
      throw new RangeError('Invalid input index');
    }
    const active = options.witness ?? true;
    const consensus = options.flags ?? blockFlags(active);
    const flags = options.policy ? consensus | relayFlags(active) : consensus;
    if ((flags & FLAGS.WITNESS) && (flags & FLAGS.TAPROOT) && isP2TR(prevout.scriptPubKey)
      && options.prevouts?.length !== tx.inputs.length) throw new Error('Taproot needs every spent output');
    const input = tx.inputs[inputIndex]!;
    const checker = transactionChecker(tx, inputIndex, prevout.value, options.prevouts);
    const run = (rules: number) =>
      verifyScript(input.scriptSig, prevout.scriptPubKey, input.witness, rules, checker);
    const checked = run(flags);
    if (checked.ok) return { ok: true };
    if (options.policy) {
      const block = run(consensus);
      if (block.ok) return { ok: false, reason: scriptErrorText(checked.error), policyOnly: true };
      return { ok: false, reason: scriptErrorText(block.error) };
    }
    return { ok: false, reason: scriptErrorText(checked.error) };
  } catch (error) { return failure(error); }
}

export function verifyInput(tx: Transaction, inputIndex: number, prevTx: Transaction): InputVerification {
  try {
    if (!Number.isInteger(inputIndex) || inputIndex < 0 || inputIndex >= tx.inputs.length) {
      throw new RangeError('Invalid input index');
    }
    const input = tx.inputs[inputIndex]!;
    // Outpoints store raw digest order; txid returns reversed display hex and ignores witness.
    if (bytesToHex(new Uint8Array(input.prevTxid).reverse()) !== txid(prevTx)) {
      throw new Error('Previous transaction txid does not match outpoint');
    }
    if (!Number.isInteger(input.vout) || input.vout < 0 || input.vout >= prevTx.outputs.length) {
      throw new RangeError('Previous output index out of range');
    }
    return verifySpend(tx, inputIndex, prevTx.outputs[input.vout]!);
  } catch (error) { return failure(error); }
}
