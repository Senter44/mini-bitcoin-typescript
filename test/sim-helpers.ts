import {
  SIM_PARAMS, makeGenesis, createNode, tip, buildBlockTemplate, mineBlock, acceptBlock, keyFromWords,
  publicKeyFromPrivate, encodePoint, hash160, concat, selectCoins, signPayment, assembleBlock,
  merkleRoot, txid, hexToBytes, hash256, serializeTransaction, checkProofOfWork, serializeBlock,
} from '../src/index.js';
import type { Block, NodeState, Transaction } from '../src/index.js';

export const alice = keyFromWords('alice');
export const bob = keyFromWords('bob');
export const scriptFor = (key: bigint) => concat(new Uint8Array([0, 20]),
  hash160(encodePoint(publicKeyFromPrivate(key))));
export const aliceScript = scriptFor(alice);
export const bobScript = scriptFor(bob);
export const TEST_PARAMS = { ...SIM_PARAMS, coinbaseMaturity: 2 };

export function nextBlock(node: NodeState, payoutScript = aliceScript): Uint8Array {
  return mineBlock(buildBlockTemplate(node, { payoutScript }));
}

export function fundedNode(): NodeState {
  let node = createNode(TEST_PARAMS, makeGenesis(TEST_PARAMS));
  for (let i = 0; i < 3; i++) node = acceptBlock(node, nextBlock(node)).node;
  return node;
}

export function payment(node: NodeState, amount = 300000n, rate = 7n, key = alice, to = bobScript) {
  const script = scriptFor(key);
  return signPayment(selectCoins(node, { script, changeScript: script, payeeScript: to, amount, rate }), key);
}

export function baseBlock(node: NodeState, transactions: readonly Transaction[] = [], fees = 0n): Block {
  const template = buildBlockTemplate(node, { payoutScript: aliceScript });
  return assembleBlock({ ...template, transactions, fees });
}

/** Rebuild only the roots requested, then do real proof of work for negative consensus tests. */
export function sealBlock(block: Block, roots = true, commitment = true): Uint8Array {
  let transactions = [...block.transactions];
  if (commitment && transactions.length) {
    const cb = transactions[0]!;
    const root = merkleRoot([new Uint8Array(32),
      ...transactions.slice(1).map(tx => hash256(serializeTransaction(tx)))]);
    const digest = hash256(concat(root, cb.inputs[0]!.witness[0] ?? new Uint8Array(32)));
    const outputs = cb.outputs.map((o, i) => i === cb.outputs.length - 1
      ? { ...o, scriptPubKey: concat(hexToBytes('6a24aa21a9ed'), digest) } : o);
    transactions = [{ ...cb, outputs }, ...transactions.slice(1)];
  }
  const root = roots && transactions.length
    ? merkleRoot(transactions.map(tx => hexToBytes(txid(tx)).reverse())) : block.header.merkleRoot;
  let header = { ...block.header, merkleRoot: root, nonce: 0 };
  while (!checkProofOfWork(header, SIM_PARAMS.powLimit)) header = { ...header, nonce: header.nonce + 1 };
  return serializeBlock({ header, transactions });
}

export function replaceCoinbase(block: Block, cb: Transaction): Block {
  return { ...block, transactions: [cb, ...block.transactions.slice(1)] };
}

export function coinAt(node: NodeState, height: number) {
  const [outpoint, coin] = [...tip(node).utxos].find(([, c]) => c.height === height)!;
  return { outpoint, coin };
}
