// Reviewer additions (Claude): each test kills a planted bug the first test suite missed.
import { expect, it } from 'vitest';
import {
  acceptBlock, acceptTransaction, assembleBlock, blockWeight, buildBlockTemplate, buildPayment,
  checkBlockTransactions, checkTransaction, concat, encodeHeight, isCoinbase, runJourney,
  selectByFeeRate, serializeTransaction, tip,
} from '../src/index.js';
import type { NodeState } from '../src/index.js';
import {
  aliceScript, baseBlock, bobScript, fundedNode, nextBlock, payment, replaceCoinbase,
} from './sim-helpers.js';

const node = fundedNode();

it('checks the whole BIP 34 height push, not only its length byte', () => {
  const base = baseBlock(node);
  const cb = base.transactions[0]!;
  const at = (height: number) => replaceCoinbase(base, { ...cb, inputs: [{ ...cb.inputs[0]!,
    scriptSig: concat(encodeHeight(height), new Uint8Array([0])) }] });
  // 17 and 18 both encode as a 1-byte push (01 11, 01 12): only the value differs.
  expect(checkBlockTransactions(at(18), tip(node).utxos, 17, node.params))
    .toMatchObject({ ok: false, code: 'bad-cb-height' });
  expect(checkBlockTransactions(at(17), tip(node).utxos, 17, node.params).ok).toBe(true);
});

it('treats a zero txid with an ordinary vout as a normal input, not a null outpoint', () => {
  const good = payment(node);
  const zeroTxid = { ...good, inputs: [{ ...good.inputs[0]!, prevTxid: new Uint8Array(32), vout: 0 }] };
  expect(isCoinbase(zeroTxid)).toBe(false);
  expect(checkTransaction(zeroTxid)).toEqual({ ok: true });
});

it('relays an output of exactly 294 sat, the P2WPKH dust threshold', () => {
  const exact = acceptTransaction(node, serializeTransaction(payment(node, 294n)));
  expect(exact.result).toEqual({ ok: true });
});

it('keeps change of exactly 294 sat', () => {
  const coin = { value: 1000n, scriptPubKey: aliceScript, height: 1, coinbase: false, order: 0 };
  // 1,000 - 565 - 141 (1 in, 2 out at 1 sat/vB) = 294
  const built = buildPayment([{ outpoint: `${'07'.repeat(32)}:0`, coin }],
    { amount: 565n, rate: 1n, payeeScript: bobScript, changeScript: aliceScript });
  expect(built.tx.outputs.map(o => o.value)).toEqual([565n, 294n]);
  expect(built.change).toBe(294n);
});

it('skips an entry that does not fit and keeps trying smaller ones', () => {
  const picked = selectByFeeRate([
    { id: 'big', weight: 3000, fee: 30000n },
    { id: 'too-big-now', weight: 2000, fee: 19000n },
    { id: 'small', weight: 400, fee: 1000n },
  ], 4000);
  expect(picked.selected.map(e => e.id)).toEqual(['big', 'small']);
  expect(picked.weight).toBe(3400);
});

it('lets a block template skip a heavy payment and still take a lighter one', () => {
  let state: NodeState = node;
  for (let i = 0; i < 2; i++) state = acceptBlock(state, nextBlock(state)).node;
  const overhead = blockWeight(assembleBlock(buildBlockTemplate(state, { payoutScript: aliceScript })));
  const heavy = payment(state, 6_000_000_000n, 10n); // two inputs: 209 vB at 10 sat/vB
  state = acceptTransaction(state, serializeTransaction(heavy)).node;
  const light = payment(state, 100_000n, 2n); // one input: 141 vB at 2 sat/vB
  state = acceptTransaction(state, serializeTransaction(light)).node;
  expect(heavy.inputs).toHaveLength(2);
  const template = buildBlockTemplate(state, { payoutScript: aliceScript, maxWeight: overhead + 600 });
  expect(template.transactions.map(tx => tx.inputs.length)).toEqual([1]);
});

it('reports a reorg only on the step where it happened', () => {
  const steps = runJourney();
  const at = (id: string) => steps.find(s => s.id === id)!;
  expect(at('settle').nodes.map(n => n.returned.length)).toEqual([0, 1, 1]);
  // Nothing reorganised during the cheats; the old 116 result must not be shown again.
  expect(at('cheats').nodes.every(n => n.dropped.length === 0 && n.returned.length === 0)).toBe(true);
}, 60000);
