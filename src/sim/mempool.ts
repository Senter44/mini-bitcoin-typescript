import { isP2PKH, isP2TR, witnessProgram } from '../script.js';
import { txid, wtxid, vsize, weight } from '../transaction.js';
import { isFinalTx, sequenceLocks, sequenceLocksPass } from '../timelock.js';
import type { Transaction } from '../transaction.js';
import { hasWitness } from './block-rules.js';
import { isCoinbase } from './coinbase.js';
import { SnapshotMap } from './immutable.js';
import type { ChainParams } from './params.js';
import { reject } from './result.js';
import type { Rejection } from './result.js';
import { outpointKey } from './utxo.js';
import type { UtxoSet } from './utxo.js';
import { checkSpends, checkTransaction } from './validate.js';
import type { LockContext } from './clock.js';
import { checkReplacement } from './replacement.js';

export type MempoolEntry = Readonly<{ id: string; tx: Transaction; fee: bigint; weight: number }>;
export type Mempool = ReadonlyMap<string, MempoolEntry>;
type RelayOptions = Readonly<{ replace?: boolean; lock?: LockContext }>;

function conflictsFor(tx: Transaction, pool: Mempool): readonly MempoolEntry[] {
  const inputs = new Set(tx.inputs.map(outpointKey));
  return [...pool.values()].filter(e => e.tx.inputs.some(i => inputs.has(outpointKey(i))));
}

function relayPrecheck(
  tx: Transaction, pool: Mempool, params: ChainParams, witnessActive: boolean,
  options: RelayOptions,
): Rejection | null {
  const basic = checkTransaction(tx);
  if (!basic.ok) return basic;
  if (isCoinbase(tx)) return reject('coinbase', 'Coinbase transactions cannot enter the mempool.');
  if (params.ruleset === 'segwit' && !witnessActive && hasWitness(tx)) {
    return reject('no-witness-yet', 'Witness payments cannot enter the mempool before activation.');
  }
  if (options.lock && !isFinalTx(tx, options.lock.height, options.lock.parentMtp)) {
    return reject('non-final', 'The absolute lock has not passed for the next block.');
  }
  const existing = pool.get(txid(tx));
  if (existing) return wtxid(existing.tx) === wtxid(tx)
    ? reject('txn-already-in-mempool', 'The same payment is already pending.')
    : reject('txn-same-nonwitness-data-in-mempool', 'The txid is pending with a different witness.');
  return null;
}

export function dustThreshold(script: Uint8Array): bigint {
  if (isP2PKH(script)) return 546n;
  if (isP2TR(script)) return 330n; // Core: (43-byte output + 67-byte discounted input) * 3.
  const program = witnessProgram(script);
  return program?.version === 0 && program.program.length === 20 ? 294n : 0n;
}

export function checkRelay(
  tx: Transaction, pool: Mempool, coins: UtxoSet, spendHeight: number, params: ChainParams,
  witnessActive = true, options: RelayOptions = {},
): Readonly<{ ok: true; entry: MempoolEntry; replaced: readonly string[] }> | Rejection {
  const precheck = relayPrecheck(tx, pool, params, witnessActive, options);
  if (precheck) return precheck;
  const conflicts = conflictsFor(tx, pool);
  if (conflicts.length && !options.replace) {
    return reject('txn-mempool-conflict', 'A first-seen mempool payment already spends this coin.');
  }
  if (tx.inputs.some(i => pool.has(outpointKey(i).split(':')[0]!))) {
    return reject('unconfirmed-input', 'Mempool inputs must already be confirmed.');
  }
  if (params.ruleset === 'legacy') {
    const policy = legacyInputs(tx, coins);
    if (policy) return policy;
  }
  const heights = tx.inputs.map(i => coins.get(outpointKey(i))?.height);
  if (options.lock && heights.every(h => h !== undefined)
    && !sequenceLocksPass(sequenceLocks(tx, heights, options.lock.mtpAt),
      options.lock.height, options.lock.parentMtp)) {
    return reject('non-BIP68-final', 'The input relative locks have not passed for the next block.');
  }
  const checked = checkSpends(tx, coins, spendHeight, params,
    params.ruleset === 'segwit' && witnessActive, true);
  if (!checked.ok) return checked;
  if (checked.fee < BigInt(vsize(tx))) {
    return reject('min relay fee not met', 'The fee is below one sat per vB.');
  }
  if (tx.outputs.some(o => o.value < dustThreshold(o.scriptPubKey))) {
    return reject('dust', 'An output is below its relay dust threshold.');
  }
  const entry = Object.freeze({ id: txid(tx), tx, fee: checked.fee, weight: weight(tx) });
  const replacement = conflicts.length ? checkReplacement(entry, conflicts) : { ok: true } as const;
  if (!replacement.ok) return replacement;
  return { ok: true, entry, replaced: Object.freeze(conflicts.map(c => c.id)) };
}

function legacyInputs(tx: Transaction, coins: UtxoSet): Rejection | null {
  // Policy is stricter than old consensus: an anyone-can-spend witness coin is nonstandard.
  for (const input of tx.inputs) {
    const coin = coins.get(outpointKey(input));
    if (!coin) return reject('bad-txns-inputs-missingorspent', 'An input coin is missing or spent.');
    if (witnessProgram(coin.scriptPubKey)) {
      return reject('bad-txns-nonstandard-inputs', 'Old mempools do not relay witness-program spends.');
    }
  }
  return null;
}

export function rebuildMempool(
  candidates: readonly Transaction[], coins: UtxoSet, height: number, params: ChainParams,
  confirmed: ReadonlySet<string>, witnessActive = true, lock?: LockContext,
): Mempool {
  const pool = new Map<string, MempoolEntry>();
  for (const tx of candidates) {
    const id = txid(tx);
    if (confirmed.has(id) || pool.has(id)) continue;
    // Trap 10: re-check every returned payment on the new tip; conflicts and immature coins disappear.
    // Reorg rebuilds preserve first-seen priority and never replace pending payments.
    const checked = checkRelay(tx, pool, coins, height + 1, params, witnessActive,
      lock ? { lock } : {});
    if (checked.ok) pool.set(id, checked.entry);
  }
  return new SnapshotMap(pool);
}
