import { expect, it } from 'vitest';
import {
  UPGRADE_PARAMS, createNode, makeGenesis, acceptBlock, buildBlockTemplate, mineBlock, parseBlock,
  tip, activeChain, segwitStateForChild, serializeBlock,
} from '../src/index.js';
import type { ChainParams, NodeState } from '../src/index.js';
import { BIP94_PARAMS, DIFFICULTY_PARAMS } from '../src/sim/params.js';
import { mineTimed } from '../src/sim/clock.js';
import { aliceScript } from './sim-helpers.js';

// Reviewer tests for milestone 10: each catches a planted bug that the original tests let through.
const G = UPGRADE_PARAMS.genesisTime;
const fresh = (params: ChainParams) => createNode(params, makeGenesis(params));
const template = (node: NodeState) => buildBlockTemplate(node, { payoutScript: aliceScript });

function append(node: NodeState, time: number): NodeState {
  const accepted = acceptBlock(node, mineBlock({ ...template(node), time }));
  expect(accepted.result.ok).toBe(true);
  return accepted.node;
}

function branch(start: NodeState, times: readonly number[]): NodeState {
  return times.reduce(append, start);
}

/** Feed `side`'s blocks into `main` without changing main's tip (equal work: first seen stays). */
function withSideBranch(main: NodeState, side: NodeState): NodeState {
  let node = main;
  for (const stored of activeChain(side).slice(1)) {
    const accepted = acceptBlock(node, serializeBlock(stored.block));
    if (accepted.result.ok) node = accepted.node;
  }
  expect(tip(node).hash).toBe(tip(main).hash);
  return node;
}

it('takes the SegWit start-time median from the block\'s own branch, not the active tip', () => {
  const start = fresh({ ...UPGRADE_PARAMS,
    segwit: { ...UPGRADE_PARAMS.segwit, startTime: G + 3000, period: 4, threshold: 3 } });
  const early = branch(start, [G + 600, G + 1200, G + 1800]); // MTP(3) = G + 1200 < start time
  const late = branch(start, [G + 5000, G + 5001, G + 5002]); // MTP(3) = G + 5001 >= start time
  const node = withSideBranch(early, late);
  expect(segwitStateForChild(node, tip(early).hash)).toBe('DEFINED');
  expect(segwitStateForChild(node, tip(late).hash)).toBe('STARTED');
});

it('applies BIP 94 against the block\'s own parent, not the active tip', () => {
  const small = { ...BIP94_PARAMS, powTargetTimespan: 1800 }; // boundary every 3 blocks
  const high = branch(fresh(small), [G + 600, G + 10000]);
  const low = branch(fresh(small), [G + 601, G + 1200]);
  const node = withSideBranch(high, low);
  // Block 3 on the low branch: G + 700 >= its parent's G + 1200 - 600, so it is allowed,
  // although it is far behind the active tip's G + 10000.
  const own = acceptBlock(node, mineBlock({ ...template(low), time: G + 700 }));
  expect(own.result.ok).toBe(true);
  const behind = acceptBlock(node, mineBlock({ ...template(high), time: G + 9399 }));
  expect(behind.result).toMatchObject({ ok: false, code: 'time-timewarp-attack' });
});

it('the default miner time follows the clock once the clock passes the template time', () => {
  const base = template(fresh(DIFFICULTY_PARAMS));
  expect(base.time).toBe(G + 600);
  const slow = mineTimed(base, { start: G, hashrate: 1 }); // one try per 600 seconds
  expect(slow.clock).toBeGreaterThan(base.time!);
  expect(slow.time).toBe(slow.clock);
  expect(parseBlock(slow.raw).header.timestamp).toBe(slow.clock);
});
