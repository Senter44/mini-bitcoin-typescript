import { bytesToHex } from '../bytes.js';
import type { Block } from '../block.js';
import type { Transaction } from '../transaction.js';
import { verifySpend } from '../verify-input.js';
import { encodeHeight, isCoinbase, isNullOutpoint } from './coinbase.js';
import { MAX_MONEY, subsidy } from './params.js';
import type { ChainParams } from './params.js';
import { reject } from './result.js';
import type { Check, Rejection } from './result.js';
import { applyTransaction, outpointKey } from './utxo.js';
import type { UtxoSet } from './utxo.js';
import { isFinalTx, sequenceLocks, sequenceLocksPass } from '../timelock.js';
import type { LockContext } from './clock.js';

export function checkTransaction(tx: Transaction): Check {
  if (!tx.inputs.length) return reject('bad-txns-vin-empty', 'The transaction has no inputs.');
  if (!tx.outputs.length) return reject('bad-txns-vout-empty', 'The transaction has no outputs.');
  if (tx.outputs.some(o => o.value < 0n || o.value > MAX_MONEY)) {
    return reject('bad-txns-vout-toolarge', 'An output value is outside the money range.');
  }
  if (tx.outputs.reduce((sum, o) => sum + o.value, 0n) > MAX_MONEY) {
    return reject('bad-txns-txouttotal-toolarge', 'The output total exceeds the money range.');
  }
  // Trap 12: each repeated input could look unspent when inspected independently.
  const keys = tx.inputs.map(outpointKey);
  if (new Set(keys).size !== keys.length) {
    return reject('bad-txns-inputs-duplicate', 'One outpoint appears twice.');
  }
  if (isCoinbase(tx)) {
    const length = tx.inputs[0]!.scriptSig.length;
    if (length < 2 || length > 100) return reject('bad-cb-length', 'Coinbase scriptSig must be 2–100 bytes.');
  } else if (tx.inputs.some(isNullOutpoint)) {
    return reject('bad-txns-prevout-null', 'Only a coinbase may use a null outpoint.');
  }
  return { ok: true };
}

export function checkSpends(
  tx: Transaction, set: UtxoSet, height: number, params: ChainParams, witnessActive = true, policy = false,
): Readonly<{ ok: true; fee: bigint }> | Rejection {
  let total = 0n;
  for (const input of tx.inputs) {
    const coin = set.get(outpointKey(input));
    if (!coin) return reject('bad-txns-inputs-missingorspent', 'An input coin is missing or spent.');
    // Trap 3: spend height includes the next block, so equality is mature.
    if (coin.coinbase && height - coin.height < params.coinbaseMaturity) {
      return reject('bad-txns-premature-spend-of-coinbase', 'The coinbase has not reached maturity.');
    }
    total += coin.value;
  }
  const fee = total - tx.outputs.reduce((sum, o) => sum + o.value, 0n);
  if (fee < 0n) return reject('bad-txns-in-belowout', 'Outputs exceed the value of the input coins.');
  // Taproot commits to every spent amount and script, in input order, from this UTXO snapshot.
  const prevouts = tx.inputs.map(input => set.get(outpointKey(input))!);
  for (let i = 0; i < tx.inputs.length; i++) {
    // Trap 5: values come only from this snapshot, and scripts are always verified without a cache.
    const checked = verifySpend(tx, i, prevouts[i]!, { witness: witnessActive, prevouts, policy });
    if (!checked.ok) return checked.policyOnly
      ? reject('non-mandatory-script-verify-flag', `Input ${i} breaks a relay rule, not a consensus rule.`)
      : reject('script-verify-failed', `Input ${i} failed script verification.`);
  }
  return { ok: true, fee };
}

export function checkBlockTransactions(
  block: Block, parentCoins: UtxoSet, height: number, params: ChainParams, witnessActive = true,
  lock?: LockContext,
): Readonly<{ ok: true; set: UtxoSet; fees: bigint }> | Rejection {
  const coinbase = block.transactions[0];
  if (!coinbase || !isCoinbase(coinbase)) return reject('bad-cb-missing', 'Coinbase must be first.');
  if (block.transactions.slice(1).some(isCoinbase)) {
    return reject('bad-cb-multiple', 'A block may contain only one coinbase.');
  }
  for (const tx of block.transactions) {
    const checked = checkTransaction(tx);
    if (!checked.ok) return checked;
  }
  // BIP 113 uses the PARENT median, never this block's timestamp; coinbase is checked too.
  if (lock && block.transactions.some(tx => !isFinalTx(tx, height, lock.parentMtp))) {
    return reject('bad-txns-nonfinal', 'A transaction absolute lock has not passed for this block.');
  }
  const prefix = encodeHeight(height);
  if (bytesToHex(coinbase.inputs[0]!.scriptSig.slice(0, prefix.length)) !== bytesToHex(prefix)) {
    return reject('bad-cb-height', 'The coinbase does not start with this block height.');
  }
  let set = parentCoins;
  let fees = 0n;
  for (const [order, tx] of block.transactions.entries()) {
    if (order !== 0) {
      if (lock && !relativeFinal(tx, set, height, lock)) {
        return reject('bad-txns-nonfinal', 'A transaction relative lock has not passed for this block.');
      }
      const checked = checkSpends(tx, set, height, params, witnessActive);
      if (!checked.ok) return checked;
      fees += checked.fee;
    }
    const applied = applyTransaction(set, tx, height, order);
    if (!applied.ok) return applied;
    set = applied.set;
  }
  if (coinbase.outputs.reduce((sum, o) => sum + o.value, 0n) > subsidy(height, params) + fees) {
    return reject('bad-cb-amount', 'The coinbase pays more than subsidy plus fees.');
  }
  return { ok: true, set, fees };
}

function relativeFinal(tx: Transaction, set: UtxoSet, height: number, lock: LockContext): boolean {
  const heights = tx.inputs.map(i => set.get(outpointKey(i))?.height);
  // Missing coins belong to checkSpends; do not invent their heights or obscure its error.
  return !heights.every(h => h !== undefined)
    || sequenceLocksPass(sequenceLocks(tx, heights, lock.mtpAt), height, lock.parentMtp);
}
