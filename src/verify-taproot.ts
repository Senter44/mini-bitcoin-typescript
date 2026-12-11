import type { Transaction, TxOutput } from './transaction.js';
import { transactionChecker } from './interpreter/checker.js';
import { blockFlags } from './interpreter/flags.js';
import { verifyWitness } from './interpreter/witness.js';

/** Compatibility entry point: every committed leaf now runs through the general interpreter. */
export function verifyTaproot(
  tx: Transaction, index: number, outputKey: Uint8Array, prevouts: readonly TxOutput[],
): void {
  if (prevouts.length !== tx.inputs.length) throw new Error('Taproot needs every spent output');
  verifyWitness(tx.inputs[index]!.witness, 1, outputKey, blockFlags(),
    transactionChecker(tx, index, prevouts[index]!.value, prevouts), false);
}
