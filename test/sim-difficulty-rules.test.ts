import { expect, it } from 'vitest';
import {
  createNode, makeGenesis, buildBlockTemplate, mineBlock, acceptBlock, tip, activeChain,
  serializeBlock, parseBlock, assembleBlock, checkProofOfWork, SIM_PARAMS, upgradeNode,
} from '../src/index.js';
import type { NodeState, ChainParams, BlockTemplate } from '../src/index.js';
import { DIFFICULTY_PARAMS, BIP94_PARAMS } from '../src/sim/params.js';
import { nextWorkRequired } from '../src/sim/difficulty.js';
import { parentMtp, setClock, mineTimed } from '../src/sim/clock.js';
import { aliceScript } from './sim-helpers.js';

const G = SIM_PARAMS.genesisTime;
const fresh = (params: ChainParams = DIFFICULTY_PARAMS) => createNode(params, makeGenesis(params));
const template = (node: NodeState) => buildBlockTemplate(node, { payoutScript: aliceScript });
function append(node: NodeState, time: number): NodeState {
  const result = acceptBlock(node, mineBlock({ ...template(node), time }));
  expect(result.result.ok).toBe(true);
  return result.node;
}
function period(spacing = 600): NodeState {
  let node = fresh();
  for (let h = 1; h < 16; h++) node = append(node, G + h * spacing);
  return node;
}
const resultAt = (node: NodeState, time: number, extra: Partial<BlockTemplate> = {}) =>
  acceptBlock(node, mineBlock({ ...template(node), time, ...extra }));

it('uses 15 gaps, the next height, and the parent branch for retargets and MTP', () => {
  let node = period();
  expect(nextWorkRequired(fresh(), fresh().tipHash)).toBe(0x2000ffff);
  expect(nextWorkRequired(node, node.tipHash)).toBe(0x2000efff);
  expect(template(node)).toMatchObject({ bits: 0x2000efff, time: G + 9600 });
  const other = period(1200);
  for (const block of activeChain(other).slice(1)) {
    const response = acceptBlock(node, serializeBlock(block.block));
    expect(response.result.ok).toBe(true); node = response.node;
  }
  expect(nextWorkRequired(node, other.tipHash)).toBe(0x2001dffe);
  expect(nextWorkRequired(node, activeChain(period()).at(-1)!.hash)).toBe(0x2000efff);
  expect(parentMtp(node, other.tipHash)).toBe(G + 12000);
  expect(parentMtp(node, period().tipHash)).toBe(G + 6000);
  const fixed = upgradeNode(node, SIM_PARAMS);
  expect(nextWorkRequired(fixed, other.tipHash)).toBe(SIM_PARAMS.bits);
});

it('rejects bad settings and unknown parents explicitly', () => {
  const node = fresh();
  expect(() => createNode({ ...DIFFICULTY_PARAMS, powTargetTimespan: 9601 }, makeGenesis(SIM_PARAMS)))
    .toThrow(RangeError);
  expect(() => nextWorkRequired(node, 'unknown')).toThrow(/parent/i);
  expect(() => parentMtp(node, 'unknown')).toThrow(/parent/i);
});

it('inherits the parent bits between retargets and when retargeting is disabled', () => {
  const node = append(period(), G + 9600);
  expect(tip(node).block.header.bits).toBe(0x2000efff);
  expect(nextWorkRequired(node, node.tipHash)).toBe(0x2000efff);
  expect(nextWorkRequired(upgradeNode(node, SIM_PARAMS), node.tipHash)).toBe(0x2000efff);
  expect(acceptBlock(node, mineBlock(template(node))).result.ok).toBe(true);
});

it('uses an upper median near genesis and rejects MTP equality, accepting MTP + 1', () => {
  let node = fresh();
  for (const [height, median] of [[0, 0], [1, 600], [2, 600], [5, 1800], [10, 3000], [15, 6000]]) {
    while (tip(node).height < height!) node = append(node, G + (tip(node).height + 1) * 600);
    expect(parentMtp(node, node.tipHash)).toBe(G + median!);
    expect(resultAt(node, G + median!).result).toMatchObject({ code: 'time-too-old' });
    expect(resultAt(node, G + median! + 1).result.ok).toBe(true);
  }
});

it('treats future rejection as temporary, accepts equality, and skips an absent clock', () => {
  const before = fresh();
  const node = setClock(before, G);
  expect(Object.isFrozen(node)).toBe(true);
  expect(before.clock).toBeNull();
  expect(node.blocks).toBe(before.blocks);
  expect(resultAt(node, G + 7200).result.ok).toBe(true);
  const raw = mineBlock({ ...template(node), time: G + 7201 });
  expect(acceptBlock(node, raw)).toMatchObject({ node, result: { code: 'time-too-new' } });
  expect(acceptBlock(setClock(node, G + 1), raw).result.ok).toBe(true);
  expect(acceptBlock(before, raw).result.ok).toBe(true);
});

it('applies BIP 94 only at a boundary, with strict less-than and only on the fixed node', () => {
  const parent = append(append(fresh(), G + 600), G + 10000);
  const small = { ...BIP94_PARAMS, powTargetTimespan: 1800 };
  const node = upgradeNode(parent, small);
  expect(resultAt(node, G + 9400).result.ok).toBe(true);
  expect(resultAt(node, G + 9399).result).toMatchObject({ code: 'time-timewarp-attack' });
  expect(resultAt(upgradeNode(parent, { ...small, enforceBip94: false }), G + 9399).result.ok).toBe(true);
  expect(resultAt(upgradeNode(parent, BIP94_PARAMS), G + 9399).result.ok).toBe(true);
});

it('checks every neighbouring pair in Core order', () => {
  const node = period();
  const wrong = { ...template(node), bits: 0x207fffff, time: parentMtp(node, node.tipHash) };
  const block = parseBlock(mineBlock(wrong));
  let header = block.header;
  while (checkProofOfWork(header, node.params.powLimit)) header = { ...header, nonce: header.nonce + 1 };
  expect(acceptBlock(node, serializeBlock({ ...block, header })).result).toMatchObject({ code: 'high-hash' });
  expect(acceptBlock(node, mineBlock(wrong)).result).toMatchObject({ code: 'bad-diffbits' });
  const high = append(node, G + 50000);
  const fixed = upgradeNode(high, { ...BIP94_PARAMS, powTargetTimespan: 600 });
  expect(resultAt(fixed, parentMtp(fixed, fixed.tipHash)).result).toMatchObject({ code: 'time-too-old' });
  const clocked = setClock(fixed, G);
  expect(resultAt(clocked, G + 10000).result).toMatchObject({ code: 'time-timewarp-attack' });
  const badRoot = assembleBlock({ ...template(setClock(node, G)), time: G + 7201 });
  let h = badRoot.header;
  while (!checkProofOfWork(h, node.params.powLimit)) h = { ...h, nonce: h.nonce + 1 };
  expect(acceptBlock(setClock(node, G), serializeBlock({ header: h, transactions: [] })).result)
    .toMatchObject({ code: 'time-too-new' });
});

it('rolls header time on every try, honours custom times, and preserves immutable bytes', () => {
  const node = fresh();
  const base = template(node);
  const seen: number[] = [];
  const mined = mineTimed(base, { start: G, hashrate: 256, chooseTime: clock => {
    seen.push(clock); return clock + 1;
  } });
  expect(seen).toEqual(Array.from({ length: mined.tries }, (_, n) => G + Math.floor((n + 1) * 600 / 256)));
  expect(mined.clock).toBe(seen.at(-1));
  expect(mined.time).toBe(mined.clock + 1);
  const parentBlock = assembleBlock(base);
  for (let nonce = 0; nonce < mined.nonce; nonce++) {
    const timestamp = G + Math.floor((nonce + 1) * 600 / 256) + 1;
    expect(checkProofOfWork({ ...parentBlock.header, nonce, timestamp }, node.params.powLimit)).toBe(false);
  }
  expect(parseBlock(mined.raw).header).toMatchObject({ timestamp: mined.time, nonce: mined.nonce });
  mined.raw.fill(0);
  expect(parseBlock(mined.raw).header.timestamp).toBe(mined.time);
  const honest = mineTimed({ ...base, time: G + 1000 }, { start: G, hashrate: 1000000 });
  expect(honest.time).toBeGreaterThanOrEqual(G + 1000);
  expect(acceptBlock(setClock(node, honest.clock), honest.raw).result.ok).toBe(true);
  expect(template(append(node, G + 10000)).time).toBe(G + 10001);
});

it('mines a template with omitted overrides and keeps the parent-time lower bound when clocks lag', () => {
  const node = fresh();
  const { bits: _bits, time: _time, ...base } = template(node);
  const mined = mineTimed(base, { start: G, hashrate: 256 });
  expect(parseBlock(mined.raw).header.bits).toBe(SIM_PARAMS.bits);
  expect(mined.time).toBe(Math.max(G + 600, mined.clock));
  const parent = append(node, G + 7000);
  const minimum = parentMtp(parent, parent.tipHash) + 1;
  const next = mineTimed(template(parent), { start: G, hashrate: 1000000,
    chooseTime: clock => Math.max(minimum, clock) });
  expect(next.time).toBe(minimum);
  expect(acceptBlock(setClock(parent, next.clock), next.raw).result.ok).toBe(true);
});

it('rejects invalid clocks, hashrates, targets and chosen uint32 times before mining forever', () => {
  const node = fresh();
  for (const seconds of [-1, 0.5, Infinity, 0x100000000]) {
    expect(() => setClock(node, seconds)).toThrow(RangeError);
    expect(() => mineTimed(template(node), { start: seconds, hashrate: 256 })).toThrow(RangeError);
    expect(() => mineTimed(template(node), { start: G, hashrate: 256, chooseTime: () => seconds }))
      .toThrow(RangeError);
  }
  for (const hashrate of [0, -1, Infinity, NaN]) {
    expect(() => mineTimed(template(node), { start: G, hashrate })).toThrow(RangeError);
  }
  expect(() => mineTimed({ ...template(node), bits: 0 }, { start: G, hashrate: 256 })).toThrow(RangeError);
});
