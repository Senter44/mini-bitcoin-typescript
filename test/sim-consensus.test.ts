import { describe, expect, it } from 'vitest';
import {
  acceptBlock, acceptTransaction, parseBlock, serializeBlock, checkProofOfWork, tip, checkTransaction,
  checkBlockTransactions, encodeHeight, bytesToHex, UtxoSet, txid, SIM_PARAMS, MAX_MONEY,
  signPayment, buildPayment, serializeTransaction, blockWeight,
} from '../src/index.js';
import type { Block, NodeState, Transaction } from '../src/index.js';
import { fixture, parse } from './segwit-fixtures.js';
import { hexToBytes } from '../src/bytes.js';
import {
  fundedNode, baseBlock, sealBlock, replaceCoinbase, payment, alice, aliceScript, bobScript, coinAt,
} from './sim-helpers.js';

const node = fundedNode();
const base = baseBlock(node);
const cb = base.transactions[0]!;
const good = payment(node);
const options = { amount: 300000n, rate: 7n, payeeScript: bobScript, changeScript: aliceScript };

function rejectBlock(block: Block | Uint8Array, code: string, state: NodeState = node) {
  const raw = block instanceof Uint8Array ? block : sealBlock(block);
  const accepted = acceptBlock(state, raw);
  expect(accepted.result).toMatchObject({ ok: false, code, reason: expect.any(String) });
  expect(accepted.node).toBe(state);
}

describe('block validation rejects only the deliberately broken rule', () => {
  it('unknown parent', () => rejectBlock({ ...base, header: {
    ...base.header, previousBlockHash: new Uint8Array(32).fill(3),
  } }, 'prev-blk-not-found'));
  it('wrong bits', () => rejectBlock({ ...base, header: {
    ...base.header, bits: 0x207fffff,
  } }, 'bad-diffbits'));
  it('high hash', () => {
    let header = base.header;
    while (checkProofOfWork(header, SIM_PARAMS.powLimit)) header = { ...header, nonce: header.nonce + 1 };
    rejectBlock(serializeBlock({ ...base, header }), 'high-hash');
  });
  it('merkle mismatch', () => rejectBlock(sealBlock({ ...base, header: {
    ...base.header, merkleRoot: new Uint8Array(32),
  } }, false, false), 'bad-txnmrklroot'));
  it('missing witness commitment', () => rejectBlock(sealBlock(replaceCoinbase(base,
    { ...cb, outputs: cb.outputs.slice(0, 1) }), true, false), 'unexpected-witness'));
  it('wrong witness commitment', () => rejectBlock(sealBlock(replaceCoinbase(base,
    { ...cb, outputs: [cb.outputs[0]!, { ...cb.outputs[1]!,
      scriptPubKey: hexToBytes(`6a24aa21a9ed${'00'.repeat(32)}`) }] }), true, false),
  'bad-witness-merkle-match'));
  it('bad reserved value', () => rejectBlock(sealBlock(replaceCoinbase(base,
    { ...cb, inputs: [{ ...cb.inputs[0]!, witness: [new Uint8Array(31)] }] }), true, false),
  'bad-witness-nonce-size'));
  it('coinbase not first', () => rejectBlock({ ...base, transactions: [good, cb] }, 'bad-cb-missing'));
  it('two coinbases', () => rejectBlock({ ...base, transactions: [cb, cb] }, 'bad-cb-multiple'));
  it.each([1, 101])('coinbase scriptSig length %i', length => rejectBlock(replaceCoinbase(base,
    { ...cb, inputs: [{ ...cb.inputs[0]!, scriptSig: new Uint8Array(length) }] }), 'bad-cb-length'));
  it('wrong height', () => rejectBlock(replaceCoinbase(base,
    { ...cb, inputs: [{ ...cb.inputs[0]!, scriptSig: new Uint8Array([0, 0]) }] }), 'bad-cb-height'));
  it('overpayment by one satoshi', () => rejectBlock(replaceCoinbase(base,
    { ...cb, outputs: [{ ...cb.outputs[0]!, value: cb.outputs[0]!.value + 1n }, cb.outputs[1]!] }),
  'bad-cb-amount'));
});

describe('block coin and resource rules', () => {
  it('immature coinbase', () => {
    const tx = signPayment(buildPayment([coinAt(node, 3)], options), alice);
    rejectBlock(baseBlock(node, [tx]), 'bad-txns-premature-spend-of-coinbase');
  });
  it('double spend inside the block', () => rejectBlock(baseBlock(node, [good, good]),
    'bad-txns-inputs-missingorspent'));
  it('duplicate input', () => rejectBlock(baseBlock(node,
    [{ ...good, inputs: [...good.inputs, ...good.inputs] }]), 'bad-txns-inputs-duplicate'));
  it('output over MAX_MONEY', () => rejectBlock(baseBlock(node,
    [{ ...good, outputs: [{ ...good.outputs[0]!, value: MAX_MONEY + 1n }] }]), 'bad-txns-vout-toolarge'));
  // Reviewer change: a cap below 4 × the stripped size is Core's bad-blk-length (checked first);
  // one unit under the full weight leaves only the witness bytes over the limit.
  it('block over the weight limit', () => rejectBlock(base, 'bad-blk-weight', {
    ...node, params: { ...node.params, maxBlockWeight: blockWeight(base) - 1 },
  }));
  it('block over the stripped length limit', () => rejectBlock(base, 'bad-blk-length', {
    ...node, params: { ...node.params, maxBlockWeight: 100 },
  }));
  it('bad signature', () => rejectBlock(baseBlock(node,
    [{ ...good, outputs: [{ ...good.outputs[0]!, value: 1n }] }]), 'script-verify-failed'));
  it('outputs greater than inputs', () => rejectBlock(baseBlock(node,
    [{ ...good, outputs: [{ ...good.outputs[0]!, value: 6_000_000_000n }] }]), 'bad-txns-in-belowout'));
  it('missing input', () => rejectBlock(baseBlock(node, [{ ...good, inputs: [{ ...good.inputs[0]!,
    prevTxid: new Uint8Array(32).fill(5) }] }]), 'bad-txns-inputs-missingorspent'));
  it('empty block', () => rejectBlock(sealBlock({ ...base, transactions: [] }), 'bad-cb-missing'));
  it('malformed bytes', () => rejectBlock(new Uint8Array([1]), 'decode-failed'));
});

describe('context-free transaction rules', () => {
  it.each([
    ['bad-txns-vin-empty', { ...good, inputs: [] }],
    ['bad-txns-vout-empty', { ...good, outputs: [] }],
    ['bad-txns-prevout-null', { ...good, inputs: [cb.inputs[0]!, good.inputs[0]!] }],
    ['bad-txns-txouttotal-toolarge', { ...good, outputs: [
      { ...good.outputs[0]!, value: MAX_MONEY }, { ...good.outputs[0]!, value: 1n },
    ] }],
  ] as const)('%s', (code, tx) => expect(checkTransaction(tx)).toMatchObject({ ok: false, code }));
});

describe('real blocks and maturity boundary', () => {
  it.each(fixture.blocks)('checks real reward and fees at $height', entry => {
    const block = parseBlock(hexToBytes(entry.rawHex));
    const previous = Object.values(fixture.prevTxs).map(parse);
    const set = new UtxoSet(previous.flatMap(tx => tx.outputs.map((output, i) =>
      [`${txid(tx)}:${i}`, { ...output, height: 0, coinbase: false, order: 0 }] as const)));
    const checked = checkBlockTransactions(block, set, entry.height, SIM_PARAMS);
    expect(checked).toMatchObject({ ok: true, fees: entry.height === 482683 ? 6817877n : 112657n });
    const coinbase = block.transactions[0]!;
    const height = encodeHeight(entry.height);
    expect(bytesToHex(coinbase.inputs[0]!.scriptSig.slice(0, height.length))).toBe(bytesToHex(height));
    const changed = { ...coinbase, outputs: coinbase.outputs.map((o, i) =>
      i === 0 ? { ...o, value: o.value + 1n } : o) };
    expect(checkBlockTransactions(replaceCoinbase(block, changed), set, entry.height, SIM_PARAMS))
      .toMatchObject({ ok: false, code: 'bad-cb-amount' });
  }, 30000);
  it('spends exactly at +100, rejects +99, and mempool uses tip +1', () => {
    const stored = tip(node);
    const coins = new UtxoSet([...stored.utxos].map(([id, c]) => [id, { ...c, height: 0 }]));
    const tx = good;
    const at = (height: number): Block => ({ ...base, transactions: [
      { ...cb, inputs: [{ ...cb.inputs[0]!, scriptSig: new Uint8Array([...encodeHeight(height), 0]) }] }, tx,
    ] });
    expect(checkBlockTransactions(at(99), coins, 99, SIM_PARAMS)).toMatchObject({
      ok: false, code: 'bad-txns-premature-spend-of-coinbase',
    });
    expect(checkBlockTransactions(at(100), coins, 100, SIM_PARAMS).ok).toBe(true);
    const state = { ...node, params: SIM_PARAMS, blocks: new Map(node.blocks).set(node.tipHash,
      { ...stored, height: 99, utxos: coins }) };
    expect(acceptTransaction(state, serializeTransaction(tx)).result.ok).toBe(true);
  });
});
