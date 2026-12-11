import { describe, expect, it } from 'vitest';
import {
  acceptTransaction, acceptBlock, serializeTransaction, tip, txid, buildPayment, signPayment,
  confirmations, selectCoins, coinsFor, MAX_MONEY, buildBlockTemplate, mineBlock, parseBlock,
} from '../src/index.js';
import type { NodeState, Transaction } from '../src/index.js';
import {
  fundedNode, payment, nextBlock, alice, aliceScript, bob, bobScript, coinAt, baseBlock, sealBlock,
} from './sim-helpers.js';

const node = fundedNode();
const good = payment(node);
const relay = (state: NodeState, tx: Transaction) => acceptTransaction(state, serializeTransaction(tx));
const poolNode = relay(node, good).node;

function rejects(tx: Transaction, code: string, state = node) {
  const response = relay(state, tx);
  expect(response.result).toMatchObject({ ok: false, code });
  expect(response.node).toBe(state);
}

describe('mempool policy', () => {
  it('accepts a good payment and does not mutate the previous pool', () => {
    expect(node.mempool.size).toBe(0);
    expect(poolNode.mempool.has(txid(good))).toBe(true);
    expect(relay(node, good).result).toEqual({ ok: true });
  });
  it('rejects replacements without an incremental fee', () =>
    rejects(payment(node, 400000n), 'insufficient fee', poolNode));
  it('rejects missing inputs', () => rejects({ ...good, inputs: [{ ...good.inputs[0]!,
    prevTxid: new Uint8Array(32).fill(1) }] }, 'bad-txns-inputs-missingorspent'));
  it('rejects an unconfirmed parent', () => {
    const coin = { ...good.outputs[0]!, height: 4, coinbase: false, order: 1 };
    const child = signPayment(buildPayment([{ outpoint: `${txid(good)}:0`, coin }], {
      amount: 10000n, rate: 2n, payeeScript: aliceScript, changeScript: bobScript,
    }), bob);
    rejects(child, 'unconfirmed-input', poolNode);
    // Consensus allows the same child after its parent in a block.
    expect(acceptBlock(node, sealBlock(baseBlock(node, [good, child]))).result.ok).toBe(true);
  });
  it('rejects insufficient relay fee', () => rejects(payment(node, 300000n, 0n), 'min relay fee not met'));
  it('rejects dust', () => rejects(payment(node, 293n), 'dust'));
  it('rejects bad signatures', () => rejects({ ...good, outputs: good.outputs.map((o, i) =>
    i === 0 ? { ...o, value: o.value + 1n } : o) }, 'script-verify-failed'));
  it('rejects immature coinbase', () => {
    const tx = signPayment(buildPayment([coinAt(node, 3)], {
      amount: 300000n, rate: 7n, payeeScript: bobScript, changeScript: aliceScript,
    }), alice);
    rejects(tx, 'bad-txns-premature-spend-of-coinbase');
  });
  it('rejects coinbases and invalid basic structure', () => {
    rejects(parseBlock(nextBlock(node)).transactions[0]!, 'coinbase');
    rejects({ ...good, outputs: [{ ...good.outputs[0]!, value: MAX_MONEY + 1n }] }, 'bad-txns-vout-toolarge');
  });
  it('rejects truncated and trailing bytes without changing state', () => {
    for (const raw of [new Uint8Array([1]), new Uint8Array([...serializeTransaction(good), 0])]) {
      expect(acceptTransaction(node, raw)).toEqual({ node, result: {
        ok: false, code: 'decode-failed', reason: 'The transaction bytes cannot be parsed.',
      } });
    }
  });
  it('wallet skips pending inputs and immature coins', () => {
    const second = payment(poolNode);
    expect(second.inputs[0]!.prevTxid).not.toEqual(good.inputs[0]!.prevTxid);
    const full = relay(poolNode, second).node;
    expect(() => payment(full)).toThrow('insufficient funds');
    expect(coinsFor(tip(node).utxos, aliceScript)).toHaveLength(3);
  });
});

describe('fork selection and mempool reconstruction', () => {
  const a = nextBlock(node);
  const b = nextBlock(poolNode, bobScript);
  const onA = acceptBlock(node, a).node;
  const onB = acceptBlock(node, b).node;
  it('keeps the first seen tip on equal work and switches for more work', () => {
    const split = acceptBlock(onB, a).node;
    expect(split.tipHash).toBe(onB.tipHash);
    expect(acceptBlock(onA, b).node.tipHash).toBe(onA.tipHash);
    expect(confirmations(split, txid(good))).toBe(1);
    const win = acceptBlock(split, nextBlock(onA));
    expect(win.result).toMatchObject({ ok: true, tipChanged: true, dropped: [onB.tipHash],
      returned: [txid(good)] });
    expect(tip(win.node).height).toBe(5);
    expect(confirmations(win.node, txid(good))).toBe(0);
    expect(win.node.mempool.has(txid(good))).toBe(true);
    expect(tip(onB).utxos).not.toBe(tip(onA).utxos);
    expect(tip(node).utxos.size).toBe(3);
  });
  it('removes confirmed payments and never duplicates a transaction in both branches', () => {
    const other = nextBlock(poolNode, aliceScript);
    const branch = acceptBlock(poolNode, other).node;
    expect(branch.mempool.size).toBe(0);
    const seen = acceptBlock(onB, other).node;
    const result = acceptBlock(seen, nextBlock(branch));
    expect(result.node.mempool.size).toBe(0);
    expect(result.result).toMatchObject({ ok: true, returned: [] });
    expect(confirmations(result.node, txid(good))).toBe(2);
  });
  it('drops returned payments that conflict with the winning branch', () => {
    const conflict = payment(node, 500000n);
    const competing = relay(node, conflict).node;
    const raw = nextBlock(competing);
    const branch = acceptBlock(competing, raw).node;
    const seen = acceptBlock(onB, raw).node;
    const result = acceptBlock(seen, nextBlock(branch));
    expect(result.node.mempool.size).toBe(0);
    expect(confirmations(result.node, txid(conflict))).toBe(2);
    expect(confirmations(result.node, txid(good))).toBe(0);
  });
  it('enforces the whole-block template cap', () => {
    expect(() => buildBlockTemplate(poolNode, { payoutScript: aliceScript, maxWeight: 100 })).toThrow();
    const template = buildBlockTemplate(poolNode, { payoutScript: aliceScript, maxWeight: 1000 });
    expect(template.transactions).toHaveLength(0);
    expect(acceptBlock(poolNode, mineBlock(template)).result.ok).toBe(true);
  });
});
