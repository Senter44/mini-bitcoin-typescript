import { expect, it } from 'vitest';
import {
  UPGRADE_PARAMS, createNode, makeGenesis, acceptBlock, acceptTransaction, buildBlockTemplate, mineBlock,
  tip, activeChain, segwitStateForChild, serializeBlock, serializeTransaction, buildPayment, signPayment,
} from '../src/index.js';
import type { ChainParams, Deployment, NodeState, Transaction } from '../src/index.js';
import { alice, aliceScript, bobScript, coinAt } from './sim-helpers.js';

// Reviewer tests for milestone 9: each catches a planted bug that the original tests let through.
const G = UPGRADE_PARAMS.genesisTime;

function nodeWith(segwit: Partial<Deployment>, extra: Partial<ChainParams> = {}): NodeState {
  const params = { ...UPGRADE_PARAMS, ...extra, segwit: { ...UPGRADE_PARAMS.segwit, ...segwit } };
  return createNode(params, makeGenesis(params));
}

function mine(node: NodeState, signal = true): NodeState {
  const raw = mineBlock(buildBlockTemplate(node, { payoutScript: aliceScript, signal }));
  const accepted = acceptBlock(node, raw);
  expect(accepted.result.ok).toBe(true);
  return accepted.node;
}

function mineTo(node: NodeState, height: number, signal: (h: number) => boolean = () => true): NodeState {
  let next = node;
  while (tip(next).height < height) next = mine(next, signal(tip(next).height + 1));
  return next;
}

const stateAt = (node: NodeState, height: number) => activeChain(node)[height]!.segwit;

it('counts only the period that just ended, not the block before it', () => {
  // Period 4, threshold 3. Block 7 ends period 1 with a signal; period 2 (8-11) has only two.
  const short = mineTo(nodeWith({ startTime: 0, period: 4, threshold: 3 }), 12, h => [7, 8, 9].includes(h));
  expect(stateAt(short, 8)).toBe('STARTED');
  expect(stateAt(short, 12)).toBe('STARTED');
  const enough = mineTo(nodeWith({ startTime: 0, period: 4, threshold: 3 }), 12, h => [8, 9, 10].includes(h));
  expect(stateAt(enough, 12)).toBe('LOCKED_IN');
});

it('opens voting from the median of the last eleven block times', () => {
  // Block h has time G + 600h. Before block 12, blocks 1-11 have median block 6, so MTP = G + 3600.
  const exact = mineTo(nodeWith({ startTime: G + 3600, period: 4 }), 12, () => false);
  expect(stateAt(exact, 8)).toBe('DEFINED');
  expect(stateAt(exact, 12)).toBe('STARTED');
  const late = mineTo(nodeWith({ startTime: G + 3601, period: 4 }), 16, () => false);
  expect(stateAt(late, 12)).toBe('DEFINED');
  expect(stateAt(late, 16)).toBe('STARTED');
});

it('waits for the minimum activation height, checked only at period boundaries', () => {
  // Locked in from block 8. A minimum of 12 activates at 12; a minimum of 13 waits for 16, as Taproot did.
  const onTime = mineTo(nodeWith({ startTime: 0, period: 4, threshold: 3, minActivationHeight: 12 }), 12);
  expect(stateAt(onTime, 8)).toBe('LOCKED_IN');
  expect(stateAt(onTime, 12)).toBe('ACTIVE');
  const later = mineTo(nodeWith({ startTime: 0, period: 4, threshold: 3, minActivationHeight: 13 }), 16);
  expect(stateAt(later, 12)).toBe('LOCKED_IN');
  expect(stateAt(later, 16)).toBe('ACTIVE');
});

it('drops witness payments when a reorg moves to a branch where the rules are not active', () => {
  // Period 2, threshold 2, coins mature after one block. Branch A signals, so its block 6 enforces SegWit.
  const shared = mine(nodeWith({ startTime: 0, period: 2, threshold: 2 }, { coinbaseMaturity: 1 }));
  let node = mineTo(shared, 5);
  expect(segwitStateForChild(node, node.tipHash)).toBe('ACTIVE');
  const options = { amount: 300000n, rate: 7n, payeeScript: bobScript, changeScript: aliceScript };
  const tx = signPayment(buildPayment([coinAt(node, 1)], options), alice);
  node = acceptTransaction(node, serializeTransaction(tx)).node;
  expect(node.mempool.size).toBe(1);
  // Branch B never signals and is one block longer. The payment's coin (block 1) exists on both branches.
  const other = mineTo(shared, 6, () => false);
  for (const block of activeChain(other).slice(2)) node = acceptBlock(node, serializeBlock(block.block)).node;
  expect(node.tipHash).toBe(other.tipHash);
  expect(segwitStateForChild(node, node.tipHash)).toBe('STARTED');
  expect(node.mempool.size).toBe(0);
});

it('rejects a payment before activation when only one of its inputs carries witness data', () => {
  const node = mineTo(nodeWith({ startTime: 0, period: 4, threshold: 3 }), 3);
  const input = (fill: number, witness: Uint8Array[]) => ({ prevTxid: new Uint8Array(32).fill(fill), vout: 0,
    scriptSig: new Uint8Array(), sequence: 0xffffffff, witness });
  const mixed: Transaction = { version: 2, locktime: 0,
    inputs: [input(1, []), input(2, [new Uint8Array([1])])],
    outputs: [{ value: 1n, scriptPubKey: bobScript }] };
  const template = buildBlockTemplate(node, { payoutScript: aliceScript });
  expect(template.witness).toBe(false);
  expect(acceptBlock(node, mineBlock({ ...template, transactions: [mixed] })).result)
    .toMatchObject({ code: 'unexpected-witness' });
});
