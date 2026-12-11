import { expect, it, vi } from 'vitest';
import * as chain from '../src/sim/chain.js';
import { lockContext } from '../src/sim/clock.js';
import { checkRelay } from '../src/sim/mempool.js';
import { reject } from '../src/sim/result.js';
import { timelockSteps } from '../src/sim/timelock-story.js';
import { timelockPlan } from '../src/sim/timelock-data.js';
import { buildPayment, signPayment } from '../src/sim/wallet.js';
import { serializeTransaction, txid } from '../src/transaction.js';
import { baseBlock, sealBlock, fundedNode, coinAt, alice, aliceScript, bobScript }
  from './sim-helpers.js';

it('uses the chosen side branch median even when another branch is active', () => {
  const node = fundedNode();
  const old = node.blocks.get(chain.tip(node).parent)!;
  const branch = Object.freeze({ ...node, tipHash: old.hash });
  const block = baseBlock(branch);
  const raw = sealBlock({ ...block, header: { ...block.header,
    timestamp: lockContext(branch, old.hash).parentMtp + 1 } });
  const both = chain.acceptBlock(node, raw);
  expect(both.result.ok).toBe(true);
  expect(both.node.tipHash).toBe(node.tipHash);
  const side = [...both.node.blocks.values()].find(b => b.height === 3 && b.hash !== node.tipHash)!;
  const sideContext = lockContext(both.node, side.hash);
  const mainContext = lockContext(both.node, node.tipHash);
  expect(sideContext.mtpAt(3)).toBe(sideContext.parentMtp);
  expect(sideContext.parentMtp).not.toBe(mainContext.parentMtp);
});

it('preserves missing-coin errors and checks finality before duplicate detection', () => {
  const node = fundedNode();
  const p = buildPayment([coinAt(node, 1)], { amount: 100000n, rate: 2n,
    locktime: 3, sequence: 0xfffffffe, payeeScript: bobScript, changeScript: aliceScript });
  const tx = signPayment(p, alice);
  const pending = chain.acceptTransaction(node, serializeTransaction(tx)).node;
  const earlier = { height: 3, parentMtp: 0, mtpAt: () => 0 };
  expect(checkRelay(tx, pending.mempool, chain.tip(node).utxos, 3, node.params,
    true, { replace: true, lock: earlier })).toMatchObject({ code: 'non-final' });
  const missing = { ...tx, locktime: 0, inputs: tx.inputs.map(i =>
    ({ ...i, prevTxid: new Uint8Array(32).fill(9), sequence: 6 })) };
  expect(chain.acceptTransaction(node, serializeTransaction(missing)).result)
    .toMatchObject({ code: 'bad-txns-inputs-missingorspent' });
  expect(chain.acceptBlock(node, sealBlock(baseBlock(node, [missing]))).result)
    .toMatchObject({ code: 'bad-txns-inputs-missingorspent' });
  expect([...pending.mempool.keys()]).toEqual([txid(tx)]);
});

it('keeps exact fee and signed wallet fields, with original defaults intact', () => {
  const coins = [coinAt(fundedNode(), 1)];
  const options = { amount: 100000n, rate: 50n, payeeScript: bobScript, changeScript: aliceScript };
  const payment = buildPayment(coins, { ...options, fee: 805n, locktime: 7, sequence: 6, version: 1 });
  expect(payment.fee).toBe(805n);
  expect(payment.tx).toMatchObject({ version: 1, locktime: 7 });
  expect(payment.tx.inputs[0]!.sequence).toBe(6);
  expect(() => buildPayment(coins, { ...options, fee: -1n })).toThrow(RangeError);
  expect(() => buildPayment(coins, { ...options, fee: coins[0]!.coin.value })).toThrow('insufficient funds');
  expect(buildPayment(coins, options).tx).toMatchObject({ version: 2, locktime: 0 });
  expect(buildPayment(coins, options).tx.inputs[0]!.sequence).toBe(0xffffffff);
});

it('owns plan bytes and never silently continues after node rejections', () => {
  const plan = timelockPlan();
  const original = plan.script;
  plan.script.fill(0); plan.people.alice.script.fill(0);
  expect(plan.script).toEqual(original);
  expect(plan.people.alice.script[1]).toBe(20);
  const path = plan.paths[0]!;
  if (path.kind !== 'script') throw new Error('Expected script path');
  const control = path.control; path.control.fill(0);
  expect(path.control).toEqual(control);
  const blocked = vi.spyOn(chain, 'acceptBlock').mockImplementation(node =>
    ({ node, result: reject('forced', 'Forced block failure') }));
  try { expect(() => [...timelockSteps()]).toThrow('Forced block failure'); }
  finally { blocked.mockRestore(); }
  const unrelayed = vi.spyOn(chain, 'acceptTransaction').mockImplementation(node =>
    ({ node, result: reject('forced', 'Forced relay failure') }));
  try { expect(() => [...timelockSteps()]).toThrow('Forced relay failure'); }
  finally { unrelayed.mockRestore(); }
});
