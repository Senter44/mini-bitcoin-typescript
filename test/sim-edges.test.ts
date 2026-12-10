import { expect, it } from 'vitest';
import {
  SnapshotMap, UtxoSet, tip, selectCoins, buildPayment, signPayment, applyTransaction, coinsFor,
  subsidy, encodeHeight, buildCoinbase, SIM_PARAMS, createNode, makeGenesis, mineBlock,
  buildBlockTemplate, dustThreshold, hexToBytes, checkBlockTransactions, acceptBlock,
} from '../src/index.js';
import type { Coin, Spendable } from '../src/index.js';
import { fundedNode, alice, aliceScript, bobScript, baseBlock, sealBlock } from './sim-helpers.js';

const node = fundedNode();
const options = { script: aliceScript, changeScript: aliceScript, payeeScript: bobScript,
  amount: 1000n, rate: 1n };

it('offers immutable map iteration without exposing a mutator', () => {
  const source = new Map([['a', 1], ['b', 2]]);
  const snapshot = new SnapshotMap(source);
  source.set('c', 3);
  expect([...snapshot.keys()]).toEqual(['a', 'b']);
  expect([...snapshot.values()]).toEqual([1, 2]);
  expect(snapshot.size).toBe(2);
  const collected: string[] = [];
  snapshot.forEach((value, key, map) => { collected.push(`${key}:${value}`); expect(map).toBe(snapshot); });
  expect(collected).toEqual(['a:1', 'b:2']);
  expect('set' in snapshot).toBe(false);
});

function fakeCoins() {
  const coin: Coin = { value: 1000n, scriptPubKey: aliceScript, height: 1, order: 0, coinbase: false };
  const entries: readonly (readonly [string, Coin])[] = [
    [`${'01'.repeat(32)}:2`, coin],
    [`${'01'.repeat(32)}:1`, coin],
    [`${'02'.repeat(32)}:0`, { ...coin, order: 1 }],
    [`${'03'.repeat(32)}:0`, { ...coin, height: 2 }],
    [`${'04'.repeat(32)}:0`, { ...coin, height: 4, value: 9000n }],
    [`${'05'.repeat(32)}:0`, { ...coin, value: 1100n }],
  ];
  const utxos = new UtxoSet(entries);
  return { ...node, blocks: new SnapshotMap([...node.blocks].map(([id, b]) =>
    [id, id === node.tipHash ? { ...b, utxos } : b] as const)) };
}

it('selects largest, then height, transaction order and output index, adding inputs until enough', () => {
  const selected = selectCoins(fakeCoins(), { ...options, amount: 3500n });
  expect(selected.coins.map(c => c.outpoint)).toEqual([
    `${'05'.repeat(32)}:0`, `${'01'.repeat(32)}:1`, `${'01'.repeat(32)}:2`, `${'02'.repeat(32)}:0`,
  ]);
  expect(() => selectCoins(fakeCoins(), { ...options, amount: 999999n })).toThrow('insufficient funds');
  expect(() => selectCoins(fakeCoins(), { ...options, amount: 0n })).toThrow('Invalid payment');
});

it('accepts the exact one-output fee boundary and rejects one satoshi less', () => {
  const coins = coinsFor(tip(fakeCoins()).utxos, aliceScript).slice(0, 1);
  expect(buildPayment(coins, { ...options, amount: 890n }).fee).toBe(110n);
  expect(() => buildPayment(coins, { ...options, amount: 891n })).toThrow('insufficient funds');
  expect(() => buildPayment([], options)).toThrow('insufficient funds');
});

it('owns wallet coin bytes and metadata instead of retaining caller mutations', () => {
  const original = { value: 1000000n, scriptPubKey: aliceScript.slice(),
    height: 1, order: 0, coinbase: false };
  const coins: Spendable[] = [{ outpoint: `${'01'.repeat(32)}:0`, coin: original }];
  const payment = buildPayment(coins, options);
  original.value = 1n;
  original.scriptPubKey.fill(0);
  expect(payment.coins[0]!.coin.value).toBe(1000000n);
  expect(payment.coins[0]!.coin.scriptPubKey).toEqual(aliceScript);
  expect(() => signPayment(payment, alice)).not.toThrow();
});

it('rejects duplicate inputs before applying and keeps the old set intact', () => {
  const set = tip(node).utxos;
  const tx = signPayment(selectCoins(node, options), alice);
  expect(applyTransaction(set, { ...tx, inputs: [...tx.inputs, ...tx.inputs] }, 4))
    .toMatchObject({ ok: false, code: 'bad-txns-inputs-duplicate' });
  expect(set.size).toBe(3);
});

it('checks dust types and permits the exact thresholds', () => {
  expect(dustThreshold(aliceScript)).toBe(294n);
  expect(dustThreshold(hexToBytes(`76a914${'00'.repeat(20)}88ac`))).toBe(546n);
  expect(dustThreshold(hexToBytes('6a'))).toBe(0n);
});

it('rejects malformed builder arguments', () => {
  for (const height of [-1, 1.5, Infinity]) {
    expect(() => subsidy(height)).toThrow();
    expect(() => encodeHeight(height)).toThrow();
  }
  expect(subsidy(0)).toBe(5000000000n);
  expect(() => subsidy(0, { ...SIM_PARAMS, halvingInterval: 0 })).toThrow();
  expect(() => buildCoinbase({ height: 1, value: 1n, payoutScript: aliceScript, extraNonce: 0,
    witnessCommitment: new Uint8Array(31) })).toThrow();
  const template = buildBlockTemplate(node, { payoutScript: aliceScript });
  for (const count of [0, 1.5, 0x100000001]) {
    expect(() => mineBlock(template, { noncesPerExtraNonce: count })).toThrow('Invalid nonce budget');
  }
});

it('validates genesis trust anchors and contextual coinbase placement', () => {
  const genesis = makeGenesis(SIM_PARAMS);
  expect(() => createNode({ ...SIM_PARAMS, bits: 0x207fffff }, genesis)).toThrow();
  const base = baseBlock(node);
  expect(() => createNode(node.params, sealBlock(base))).toThrow('null parent');
  const cb = base.transactions[0]!;
  expect(checkBlockTransactions({ ...base, transactions: [] }, new UtxoSet(), 4, node.params))
    .toMatchObject({ ok: false, code: 'bad-cb-missing' });
  expect(checkBlockTransactions({ ...base, transactions: [cb, cb] }, new UtxoSet(), 4, node.params))
    .toMatchObject({ ok: false, code: 'bad-cb-multiple' });
  const noHeight = { ...base, header: { ...base.header, previousBlockHash: new Uint8Array(32) } };
  expect(() => createNode(node.params, sealBlock(noHeight))).toThrow('height');
  expect(acceptBlock(node, sealBlock(base)).result.ok).toBe(true);
});
