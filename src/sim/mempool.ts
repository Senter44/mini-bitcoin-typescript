import { isP2PKH, isP2TR, witnessProgram } from '../script.js';
import { txid, vsize, weight } from '../transaction.js';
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

export type MempoolEntry = Readonly<{ id: string; tx: Transaction; fee: bigint; weight: number }>;
export type Mempool = ReadonlyMap<string, MempoolEntry>;

export function dustThreshold(script: Uint8Array): bigint {
  if (isP2PKH(script)) return 546n;
  if (isP2TR(script)) return 330n; // Core: (43-byte output + 67-byte discounted input) * 3.
  const program = witnessProgram(script);
  return program?.version === 0 && program.program.length === 20 ? 294n : 0n;
}

export function checkRelay(
  tx: Transaction, pool: Mempool, coins: UtxoSet, spendHeight: number, params: ChainParams,
  witnessActive = true,
): Readonly<{ ok: true; entry: MempoolEntry }> | Rejection {
  const basic = checkTransaction(tx);
  if (!basic.ok) return basic;
  if (isCoinbase(tx)) return reject('coinbase', 'Coinbase transactions cannot enter the mempool.');
  if (params.ruleset === 'segwit' && !witnessActive && hasWitness(tx)) {
    return reject('no-witness-yet', 'Witness payments cannot enter the mempool before activation.');
  }
  const spent = new Set(Array.from(pool.values()).flatMap(e => e.tx.inputs.map(outpointKey)));
  if (tx.inputs.some(i => spent.has(outpointKey(i)))) {
    return reject('txn-mempool-conflict', 'A first-seen mempool payment already spends this coin.');
  }
  if (tx.inputs.some(i => pool.has(outpointKey(i).split(':')[0]!))) {
    return reject('unconfirmed-input', 'Mempool inputs must already be confirmed.');
  }
  if (params.ruleset === 'legacy') {
    const policy = legacyInputs(tx, coins);
    if (policy) return policy;
  }
  const checked = checkSpends(tx, coins, spendHeight, params, params.ruleset === 'segwit' && witnessActive);
  if (!checked.ok) return checked;
  if (checked.fee < BigInt(vsize(tx))) {
    return reject('min relay fee not met', 'The fee is below one sat per vB.');
  }
  if (tx.outputs.some(o => o.value < dustThreshold(o.scriptPubKey))) {
    return reject('dust', 'An output is below its relay dust threshold.');
  }
  return { ok: true, entry: Object.freeze({ id: txid(tx), tx, fee: checked.fee, weight: weight(tx) }) };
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
  confirmed: ReadonlySet<string>, witnessActive = true,
): Mempool {
  const pool = new Map<string, MempoolEntry>();
  for (const tx of candidates) {
    const id = txid(tx);
    if (confirmed.has(id) || pool.has(id)) continue;
    // Trap 10: re-check every returned payment on the new tip; conflicts and immature coins disappear.
    const checked = checkRelay(tx, pool, coins, height + 1, params, witnessActive);
    if (checked.ok) pool.set(id, checked.entry);
  }
  return new SnapshotMap(pool);
}
