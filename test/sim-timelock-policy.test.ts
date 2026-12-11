import { expect, it } from 'vitest';
import { acceptTransaction, acceptBlock, tip } from '../src/sim/chain.js';
import { lockContext, parentMtp } from '../src/sim/clock.js';
import { checkRelay, rebuildMempool } from '../src/sim/mempool.js';
import { buildPayment, signPayment } from '../src/sim/wallet.js';
import { serializeTransaction, txid } from '../src/transaction.js';
import { baseBlock, sealBlock, fundedNode, coinAt, alice, aliceScript, bobScript, nextBlock }
  from './sim-helpers.js';

const node = fundedNode();
const make = (heights: number[], fee: bigint, locktime = 0, sequence = 0xffffffff) =>
  signPayment(buildPayment(heights.map(h => coinAt(node, h)), {
    amount: 100000n, rate: 1n, fee, locktime, sequence, payeeScript: bobScript, changeScript: aliceScript,
  }), alice);
const relay = (n: typeof node, tx: ReturnType<typeof make>) => acceptTransaction(n, serializeTransaction(tx));

it('replaces two confirmed-input conflicts atomically without requiring opt-in', () => {
  const a = make([1], 500n); const b = make([2], 500n);
  const pending = relay(relay(node, a).node, b).node;
  const replacement = make([1, 2], 4000n);
  const result = relay(pending, replacement);
  expect(result.result).toEqual({ ok: true });
  expect([...result.node.mempool.keys()]).toEqual([txid(replacement)]);
  expect(pending.mempool.size).toBe(2);
  expect(checkRelay(replacement, pending.mempool, tip(node).utxos, 4, node.params))
    .toMatchObject({ code: 'txn-mempool-conflict' });
  expect(relay(pending, a).result).toMatchObject({ code: 'txn-already-in-mempool' });
  const altered = { ...a, inputs: a.inputs.map(i => ({ ...i, witness: [new Uint8Array(64)] })) };
  expect(relay(pending, altered).result).toMatchObject({ code: 'txn-same-nonwitness-data-in-mempool' });
  expect(rebuildMempool([a, replacement], tip(node).utxos, 3, node.params, new Set()).size).toBe(1);
});

it('enforces absolute and relative locks in blocks and relay, including coinbase finality', () => {
  for (const [t, code] of [[make([1], 500n, 4, 0xfffffffe), 'non-final'],
    [make([1], 500n, 0, 4), 'non-BIP68-final']] as const) {
    expect(relay(node, t).result).toMatchObject({ code });
    expect(acceptBlock(node, sealBlock(baseBlock(node, [t], 500n))).result)
      .toMatchObject({ code: 'bad-txns-nonfinal' });
  }
  const block = baseBlock(node);
  const cb = { ...block.transactions[0]!, locktime: 4,
    inputs: block.transactions[0]!.inputs.map(i => ({ ...i, sequence: 0xfffffffe })) };
  expect(acceptBlock(node, sealBlock({ ...block, transactions: [cb] })).result)
    .toMatchObject({ code: 'bad-txns-nonfinal' });
  const ready = make([1], 500n, 3, 0xfffffffe);
  expect(relay(node, ready).result.ok).toBe(true);
  const lower = { height: 3, parentMtp: parentMtp(node, node.tipHash), mtpAt: () => 0 };
  expect(rebuildMempool([ready], tip(node).utxos, 2, node.params, new Set(), true, lower).size).toBe(0);
});

it('uses the requested branch for lock context and rejects unknown ancestors', () => {
  const other = acceptBlock(node, nextBlock(node, bobScript)).node;
  const ctx = lockContext(other, node.tipHash);
  expect(ctx.height).toBe(4);
  expect(ctx.parentMtp).toBe(parentMtp(node, node.tipHash));
  expect(ctx.mtpAt(0)).toBe(node.params.genesisTime);
  expect(() => lockContext(node, 'missing')).toThrow();
  expect(() => ctx.mtpAt(4)).toThrow(RangeError);
});
