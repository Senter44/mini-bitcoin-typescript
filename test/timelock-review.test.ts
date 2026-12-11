import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { hexToBytes } from '../src/bytes.js';
import { parseTransaction, serializeTransaction, txid } from '../src/transaction.js';
import { checkSequenceVerify } from '../src/timelock.js';
import { checkReplacement } from '../src/sim/replacement.js';
import { acceptBlock, acceptTransaction, tip } from '../src/sim/chain.js';
import { parentMtp } from '../src/sim/clock.js';
import { buildBlockTemplate, mineBlock } from '../src/sim/miner.js';
import { buildPayment, signPayment } from '../src/sim/wallet.js';
import { alice, aliceScript, bobScript, coinAt, fundedNode, nextBlock } from './sim-helpers.js';

// Reviewer tests (Claude): cases that planted bugs showed were not yet pinned down.
const fixture = JSON.parse(readFileSync(new URL('./fixtures/timelocks.json', import.meta.url), 'utf8')) as {
  coreVectors: { tx: string }[];
};
const base = parseTransaction(hexToBytes(fixture.coreVectors[0]!.tx)).tx;
const tx = (version: number, sequence: number) =>
  ({ ...base, version, inputs: [{ ...base.inputs[0]!, sequence }] });

it('CSV reads the version as unsigned, like Core: 0xffffffff and 0x80000000 count as at least 2', () => {
  // Parsed versions are signed int32, so these two arrive as -1 and -2147483648.
  for (const version of [-1, -0x80000000]) {
    expect(() => checkSequenceVerify(6n, tx(version, 6), 0)).not.toThrow();
  }
  for (const version of [0, 1]) {
    expect(() => checkSequenceVerify(6n, tx(version, 6), 0)).toThrow('Locktime requirement not satisfied');
  }
});

it('names the rule and the numbers when a replacement pays too little', () => {
  const old = [{ fee: 705n, weight: 561 }];
  // One sat below the old fee breaks rule 3 (total fee), not only rule 4 (extra fee).
  expect(checkReplacement({ fee: 704n, weight: 561 }, old)).toEqual({ ok: false, code: 'insufficient fee',
    reason: 'Pays 704 sat, less than the 705 sat it replaces.' });
  expect(checkReplacement({ fee: 845n, weight: 561 }, old)).toEqual({ ok: false, code: 'insufficient fee',
    reason: 'Extra fee 140 sat is below the 141 sat needed (1 sat/vB × 141 vB).' });
});

it('drops a pending date-locked payment when a reorg lowers the median time past', () => {
  let node = fundedNode();
  const fork = node.tipHash;
  for (let i = 0; i < 2; i++) node = acceptBlock(node, nextBlock(node)).node;
  // A date just below the tip's median time: final for the next block on this branch.
  const lock = parentMtp(node, node.tipHash) - 1;
  const locked = signPayment(buildPayment([coinAt(node, 1)], { amount: 100000n, rate: 2n, locktime: lock,
    sequence: 0xfffffffe, payeeScript: bobScript, changeScript: aliceScript }), alice);
  node = acceptTransaction(node, serializeTransaction(locked)).node;
  expect(node.mempool.has(txid(locked))).toBe(true);
  // A longer branch from the fork, each block with the lowest allowed timestamp (median + 1).
  let parent = fork;
  for (let i = 0; i < 3; i++) {
    const view = Object.freeze({ ...node, tipHash: parent, mempool: new Map() });
    const template = buildBlockTemplate(view, { payoutScript: bobScript });
    const accepted = acceptBlock(node, mineBlock({ ...template, time: parentMtp(node, parent) + 1 }));
    if (!accepted.result.ok) throw new Error(accepted.result.reason);
    node = accepted.node; parent = accepted.result.hash;
  }
  expect([node.tipHash, tip(node).height]).toEqual([parent, 6]);
  expect(parentMtp(node, node.tipHash)).toBeLessThanOrEqual(lock);
  // The rebuilt mempool re-checks finality on the new tip, so the miner never builds an invalid block.
  expect(node.mempool.has(txid(locked))).toBe(false);
  expect(acceptBlock(node, nextBlock(node)).result.ok).toBe(true);
});
