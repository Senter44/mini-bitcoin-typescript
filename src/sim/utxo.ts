import { bytesToHex } from '../bytes.js';
import type { Transaction, TxInput } from '../transaction.js';
import { txid } from '../transaction.js';
import { isCoinbase } from './coinbase.js';
import { SnapshotMap } from './immutable.js';
import { reject } from './result.js';
import type { Rejection } from './result.js';

export type Coin = Readonly<{
  value: bigint; scriptPubKey: Uint8Array; height: number; coinbase: boolean; order: number;
}>;
export type Spendable = Readonly<{ outpoint: string; coin: Coin }>;

function ownCoin(coin: Coin): Coin {
  const script = coin.scriptPubKey.slice();
  return Object.freeze({ ...coin, get scriptPubKey() { return script.slice(); } });
}

export class UtxoSet extends SnapshotMap<string, Coin> {
  constructor(entries: Iterable<readonly [string, Coin]> = []) {
    super(Array.from(entries, ([id, coin]) => [id, ownCoin(coin)] as const));
  }
}

export function outpointKey(input: TxInput): string {
  return `${bytesToHex(input.prevTxid.slice().reverse())}:${input.vout}`;
}

export function applyTransaction(
  set: UtxoSet, tx: Transaction, height: number, order = 0,
): Readonly<{ ok: true; set: UtxoSet }> | Rejection {
  const next = new Map(set);
  const coinbase = isCoinbase(tx);
  if (!coinbase) {
    const seen = new Set<string>();
    for (const input of tx.inputs) {
      const key = outpointKey(input);
      // Trap 12: check duplication as a whole, before availability can hide the cause.
      if (seen.has(key)) return reject('bad-txns-inputs-duplicate', 'One outpoint appears twice.');
      seen.add(key);
    }
    for (const key of seen) {
      if (!next.delete(key)) return reject('bad-txns-inputs-missingorspent', 'An input is missing or spent.');
    }
  }
  tx.outputs.forEach((output, vout) => {
    if (output.scriptPubKey[0] !== 0x6a) {
      next.set(`${txid(tx)}:${vout}`, { ...output, height, coinbase, order });
    }
  });
  // Trap 9: never mutate a parent snapshot or retain caller-owned byte arrays.
  return Object.freeze({ ok: true, set: new UtxoSet(next) });
}

export function coinsFor(set: UtxoSet, script: Uint8Array): readonly Spendable[] {
  return Object.freeze(Array.from(set).filter(([, coin]) =>
    bytesToHex(coin.scriptPubKey) === bytesToHex(script)).map(([outpoint, coin]) =>
    Object.freeze({ outpoint, coin })));
}
