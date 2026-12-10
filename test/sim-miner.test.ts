import { expect, it } from 'vitest';
import {
  SIM_PARAMS, selectByFeeRate, makeGenesis, createNode, buildBlockTemplate, mineBlock,
  mineBlockWithStats, parseBlock, checkProofOfWork, acceptBlock, blockWeight, tip, bytesToHex,
} from '../src/index.js';

it.each([[7, true, 992, 15484, 'ABCDEAliceFGH'], [6, true, 992, 15343, 'ABCDEAliceFGH'],
  [5, false, 961, 15047, 'ABCDEFAliceGH'], [1, false, 961, 15047, 'ABCDEFGHAlice'],
  [40, true, 992, 20137, 'AliceABCDEFGH']])('selects the page mempool at %i sat/vB',
  (rate, included, used, fees, order) => {
    const sizes = [141, 209, 110, 250, 141, 110, 300, 209, 141];
    const rates = [30, 22, 15, 11, 9, 5, 3, 2, rate];
    const entries = [...'ABCDEFGH', 'Alice'].map((id, i) => ({
      id, weight: sizes[i]! * 4, fee: BigInt(sizes[i]! * rates[i]!),
    }));
    const result = selectByFeeRate(entries, 4000);
    expect(result.ordered.map(e => e.id).join('')).toBe(order);
    expect(result.selected.some(e => e.id === 'Alice')).toBe(included);
    expect(result.weight / 4).toBe(used);
    expect(result.fees).toBe(BigInt(fees));
    expect(entries[0]!.id).toBe('A');
  });

it('mines real toy proof of work and rolls over the extra nonce', () => {
  const node = createNode(SIM_PARAMS, makeGenesis(SIM_PARAMS));
  expect(tip(node).utxos.size).toBe(0);
  expect(tip(node).totalWork).toBe(256n);
  const template = buildBlockTemplate(node, { payoutScript: new Uint8Array([0, 20, ...new Uint8Array(20)]) });
  const mined = mineBlockWithStats(template, { noncesPerExtraNonce: 4 });
  const block = parseBlock(mined.raw);
  expect(mined.extraNonce).toBeGreaterThan(0);
  expect(mined.tries).toBe(mined.extraNonce * 4 + mined.nonce + 1);
  expect(checkProofOfWork(block.header)).toBe(false);
  expect(checkProofOfWork(block.header, SIM_PARAMS.powLimit)).toBe(true);
  const connected = acceptBlock(node, mined.raw);
  expect(connected.result.ok).toBe(true);
  expect(tip(connected.node).totalWork).toBe(512n);
  const standard = parseBlock(mineBlock(template));
  expect(bytesToHex(block.transactions[0]!.inputs[0]!.scriptSig))
    .not.toBe(bytesToHex(standard.transactions[0]!.inputs[0]!.scriptSig));
  expect(bytesToHex(block.header.merkleRoot)).not.toBe(bytesToHex(standard.header.merkleRoot));
  expect(blockWeight(block)).toBeLessThanOrEqual(SIM_PARAMS.maxBlockWeight);
});
