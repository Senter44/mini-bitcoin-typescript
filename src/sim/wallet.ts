import { bytesToHex, hexToBytes } from '../bytes.js';
import { sign } from '../ecdsa.js';
import { encodeDER } from '../der.js';
import { hash160 } from '../hash.js';
import { encodePoint, publicKeyFromPrivate } from '../keys.js';
import { segwitSighash, SIGHASH_ALL } from '../sighash.js';
import { parseTransaction, serializeTransaction } from '../transaction.js';
import type { Transaction } from '../transaction.js';
import { concat } from '../writer.js';
import { coinsFor, outpointKey, UtxoSet } from './utxo.js';
import type { Coin, Spendable } from './utxo.js';
import type { NodeState } from './chain.js';

export type PaymentOptions = Readonly<{
  amount: bigint; rate: bigint; payeeScript: Uint8Array; changeScript: Uint8Array;
  fee?: bigint; locktime?: number; sequence?: number; version?: number;
}>;
export type Payment = Readonly<{
  tx: Transaction; coins: readonly Spendable[]; fee: bigint; change: bigint; estimatedVsize: number;
}>;

export function estimateVsize(inputs: number, outputs: number): number {
  // Trap 6: reserve a 72-byte signature item BEFORE signing; real low-s signatures can be shorter.
  return Math.ceil(10.5 + 68 * inputs + 31 * outputs);
}

export function buildPayment(coins: readonly Spendable[], options: PaymentOptions): Payment {
  const { amount, rate, payeeScript, changeScript } = options;
  if (amount <= 0n || rate < 0n || (options.fee !== undefined && options.fee < 0n)) {
    throw new RangeError('Invalid payment amount or fee rate');
  }
  const total = coins.reduce((sum, c) => sum + c.coin.value, 0n);
  const change = total - amount - (options.fee ?? BigInt(estimateVsize(coins.length, 2)) * rate);
  if (!coins.length || total - amount < (options.fee ?? BigInt(estimateVsize(coins.length, 1)) * rate)) {
    throw new Error('insufficient funds');
  }
  // Payee then change is convenient here; a real wallet would shuffle outputs for privacy.
  const outputs = [{ value: amount, scriptPubKey: payeeScript }];
  if (change >= 294n) outputs.push({ value: change, scriptPubKey: changeScript });
  const inputs = coins.map(({ outpoint }) => {
    const [id, index] = outpoint.split(':');
    return { prevTxid: hexToBytes(id!).reverse(), vout: Number(index), scriptSig: new Uint8Array(),
      sequence: options.sequence ?? 0xffffffff, witness: [] };
  });
  // Set all signed fields before signing: version, sequence and locktime are committed to.
  const tx = parseTransaction(serializeTransaction({ version: options.version ?? 2, inputs, outputs,
    locktime: options.locktime ?? 0 })).tx;
  const owned = new UtxoSet(coins.map(c => [c.outpoint, c.coin]));
  const selected = coins.map(c => Object.freeze({ outpoint: c.outpoint, coin: owned.get(c.outpoint)! }));
  return Object.freeze({ tx, coins: Object.freeze(selected), change: change >= 294n ? change : 0n,
    fee: total - outputs.reduce((sum, o) => sum + o.value, 0n),
    estimatedVsize: estimateVsize(inputs.length, outputs.length) });
}

function oldest(a: Spendable, b: Spendable): number {
  const age = a.coin.height - b.coin.height || a.coin.order - b.coin.order;
  return age || Number(a.outpoint.split(':')[1]) - Number(b.outpoint.split(':')[1]);
}

export function selectCoins(
  node: NodeState, options: PaymentOptions & Readonly<{ script: Uint8Array }>,
): Payment {
  const head = node.blocks.get(node.tipHash)!;
  // Trap 13: the wallet excludes pending spends even though they still exist in the tip's UTXOs.
  const spent = new Set(Array.from(node.mempool.values()).flatMap(e => e.tx.inputs.map(outpointKey)));
  const candidates = coinsFor(head.utxos, options.script).filter(c => !spent.has(c.outpoint)
    && c.coin.height <= head.height
    && (!c.coin.coinbase || head.height + 1 - c.coin.height >= node.params.coinbaseMaturity));
  const ordered = [...candidates].sort((a, b) => a.coin.value === b.coin.value
    ? oldest(a, b) : a.coin.value > b.coin.value ? -1 : 1);
  const chosen: Spendable[] = [];
  for (const coin of ordered) {
    chosen.push(coin);
    try { return buildPayment(chosen, options); }
    catch (error) {
      if (!(error instanceof Error) || error.message !== 'insufficient funds') throw error;
    }
  }
  throw new Error('insufficient funds');
}

export function signP2wpkhInput(
  tx: Transaction, index: number, coin: Pick<Coin, 'value' | 'scriptPubKey'>, privateKey: bigint,
): Transaction {
  const pubkey = encodePoint(publicKeyFromPrivate(privateKey));
  const keyHash = hash160(pubkey);
  if (bytesToHex(coin.scriptPubKey) !== bytesToHex(concat(new Uint8Array([0, 20]), keyHash))) {
    throw new Error('The private key does not match the coin witness program');
  }
  const code = concat(hexToBytes('76a914'), keyHash, hexToBytes('88ac'));
  const digest = segwitSighash(tx, index, code, coin.value, SIGHASH_ALL);
  const signature = concat(encodeDER(sign(digest, privateKey)), new Uint8Array([SIGHASH_ALL]));
  const inputs = tx.inputs.map((input, i) =>
    i === index ? { ...input, witness: [signature, pubkey] } : input);
  return parseTransaction(serializeTransaction({ ...tx, inputs })).tx;
}

export function signPayment(payment: Payment, privateKey: bigint): Transaction {
  return payment.coins.reduce((tx, c, i) => signP2wpkhInput(tx, i, c.coin, privateKey), payment.tx);
}
