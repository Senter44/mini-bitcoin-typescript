import { bytesToHex, hexToBytes } from '../bytes.js';
import { publicKeyFromPrivate } from '../keys.js';
import { schnorrSign, xOnly } from '../schnorr.js';
import { taprootSighash } from '../sighash.js';
import { tapLeafHash, taprootPrivateKey, taprootTweak } from '../taproot.js';
import type { TapLeaf } from '../taproot.js';
import { parseTransaction, serializeTransaction, vsize } from '../transaction.js';
import type { Transaction, TxOutput } from '../transaction.js';
import { concat } from '../writer.js';
import { scriptNumberPush } from '../timelock.js';
import type { Spendable } from './utxo.js';

export type TaprootPath = Readonly<{ kind: 'key'; privateKey: bigint; root?: Uint8Array }>
  | Readonly<{ kind: 'script'; leaf: TapLeaf; control: Uint8Array; keys: readonly (bigint | null)[] }>;

export function tapscriptSingleKey(key: Uint8Array): Uint8Array {
  if (key.length !== 32) throw new RangeError('Tapscript key must be 32 bytes');
  return concat(new Uint8Array([32]), key, new Uint8Array([0xac]));
}

export function tapscriptTimelock(
  kind: 'after-height' | 'after-blocks', n: bigint, key: Uint8Array,
): Uint8Array {
  return concat(scriptNumberPush(n), new Uint8Array([kind === 'after-height' ? 0xb1 : 0xb2, 0x75]),
    tapscriptSingleKey(key));
}

export function tapscriptThreshold(keys: readonly Uint8Array[], m: number): Uint8Array {
  if (keys.length < 2 || keys.length > 16 || !Number.isInteger(m) || m < 1 || m > keys.length) {
    throw new RangeError('Tapscript threshold needs 1 <= m <= n and 2 <= n <= 16');
  }
  const scripts = keys.map((key, i) => {
    const script = tapscriptSingleKey(key);
    script[33] = i === 0 ? 0xac : 0xba;
    return script;
  });
  return concat(...scripts, new Uint8Array([0x50 + m, 0x9c]));
}

export function withTaprootWitness(
  tx: Transaction, index: number, witness: readonly Uint8Array[],
): Transaction {
  const inputs = tx.inputs.map((input, i) => i === index ? { ...input, witness } : input);
  return parseTransaction(serializeTransaction({ ...tx, inputs })).tx;
}

export function signTaprootKeyInput(
  tx: Transaction, index: number, prevouts: readonly TxOutput[], privateKey: bigint, root?: Uint8Array,
): Transaction {
  const output = taprootTweak(xOnly(publicKeyFromPrivate(privateKey)), root);
  const script = concat(new Uint8Array([0x51, 32]), output.outputKey);
  if (bytesToHex(prevouts[index]!.scriptPubKey) !== bytesToHex(script)) {
    throw new Error('The private key and tree do not match the Taproot coin');
  }
  // Key path uses the TWEAKED secret; leaf signatures below use their own untweaked secrets.
  const sig = schnorrSign(taprootSighash(tx, index, prevouts), taprootPrivateKey(privateKey, root));
  return withTaprootWitness(tx, index, [sig]);
}

export function signTaprootScriptInput(
  tx: Transaction, index: number, prevouts: readonly TxOutput[], leaf: TapLeaf,
  control: Uint8Array, keys: readonly (bigint | null)[],
): Transaction {
  const digest = taprootSighash(tx, index, prevouts, 0, { leafHash: tapLeafHash(leaf) });
  const signatures = keys.map(key => key === null ? new Uint8Array() : schnorrSign(digest, key));
  return withTaprootWitness(tx, index, [...signatures.reverse(), leaf.script, control]);
}

export function buildTaprootSpend(
  spendable: Spendable, payeeScript: Uint8Array, rate: bigint, path: TaprootPath,
  options: Readonly<{ locktime?: number; sequence?: number; version?: number }> = {},
): Readonly<{ tx: Transaction; fee: bigint }> {
  if (rate < 0n) throw new RangeError('Fee rate must be nonnegative');
  const [id, vout] = spendable.outpoint.split(':');
  const witness = path.kind === 'key' ? [new Uint8Array(64)]
    : [...path.keys.map(key => new Uint8Array(key === null ? 0 : 64)).reverse(),
      path.leaf.script, path.control];
  const draft: Transaction = { version: options.version ?? 2, locktime: options.locktime ?? 0,
    inputs: [{ prevTxid: hexToBytes(id!).reverse(), vout: Number(vout), scriptSig: new Uint8Array(),
      sequence: options.sequence ?? 0xffffffff, witness }],
    outputs: [{ value: spendable.coin.value, scriptPubKey: payeeScript }] };
  // DEFAULT Schnorr signatures are always 64 bytes: fee is exact BEFORE signing.
  const fee = BigInt(vsize(draft)) * rate;
  if (fee >= spendable.coin.value) throw new Error('insufficient funds');
  const tx = { ...draft, outputs: [{ value: spendable.coin.value - fee, scriptPubKey: payeeScript }] };
  const signed = path.kind === 'key'
    ? signTaprootKeyInput(tx, 0, [spendable.coin], path.privateKey, path.root)
    : signTaprootScriptInput(tx, 0, [spendable.coin], path.leaf, path.control, path.keys);
  return Object.freeze({ tx: signed, fee });
}
