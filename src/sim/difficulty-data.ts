import { addressToScriptPubKey, decodeAddress, p2wpkhAddress } from '../address.js';
import { bitsToTarget } from '../block.js';
import { encodePoint, keyFromWords, publicKeyFromPrivate } from '../keys.js';
import { acceptBlock, createNode, tip } from './chain.js';
import type { NodeState, BlockResult } from './chain.js';
import { mineTimed, parentMtp, setClock } from './clock.js';
import { difficultyRatio } from './difficulty.js';
import { makeGenesis } from './genesis.js';
import { buildBlockTemplate } from './miner.js';
import { BIP94_PARAMS, DIFFICULTY_PARAMS, MAX_FUTURE_BLOCK_TIME } from './params.js';
import type { DifficultyCheck } from './difficulty-checks.js';

export type DifficultyBlock = Readonly<{
  height: number; hash: string; bits: number; difficulty: number; hashrate: number;
  nonce: number; tries: number; clock: number; time: number; miner: string;
}>;
export type DifficultyNode = Readonly<{
  name: string; rules: string; height: number; hash: string; bits: number; difficulty: number;
  ok: boolean; code: string;
}>;
export type DifficultyPeriod = Readonly<{
  period: number; first: number; last: number; count: number; hashrate: number; bits: number | null;
  difficulty: number | null; realMinutes: number | null; headerMinutes: number | null;
}>;
export type Retarget = Readonly<{
  height: number; span: number; clampedSpan: number; bits: number; factor: number; capped: boolean;
}>;
export type DifficultyStep = Readonly<{
  id: string; phase: string; milestone: boolean; summary: string; nodes: readonly DifficultyNode[];
  periods: readonly DifficultyPeriod[]; retargets: readonly Retarget[]; checks: readonly DifficultyCheck[];
  block?: DifficultyBlock;
}>;
export type DifficultyContext = Readonly<{
  nodes: readonly NodeState[]; results: readonly BlockResult[]; blocks: readonly DifficultyBlock[];
  retargets: readonly Retarget[]; scripts: Readonly<Record<'miners' | 'warp miner', Uint8Array>>;
}>;

function scripts(): DifficultyContext['scripts'] {
  const make = (words: string) => addressToScriptPubKey(decodeAddress(
    p2wpkhAddress(encodePoint(publicKeyFromPrivate(keyFromWords(words))), 'regtest'), 'regtest'));
  const honest = make('miners');
  const warp = make('warp miner');
  return Object.freeze({ get miners() { return honest.slice(); },
    get 'warp miner'() { return warp.slice(); } });
}

export function difficultyContext(): DifficultyContext {
  const genesis = makeGenesis(DIFFICULTY_PARAMS);
  const nodes = [DIFFICULTY_PARAMS, BIP94_PARAMS].map(p => setClock(createNode(p, genesis), p.genesisTime));
  const block = Object.freeze({ height: 0, hash: nodes[0]!.tipHash, bits: DIFFICULTY_PARAMS.bits,
    difficulty: 1, hashrate: 256, nonce: tip(nodes[0]!).block.header.nonce, tries: 0,
    clock: DIFFICULTY_PARAMS.genesisTime, time: DIFFICULTY_PARAMS.genesisTime, miner: 'genesis' });
  return Object.freeze({ nodes: Object.freeze(nodes), results: Object.freeze([]),
    blocks: Object.freeze([block]), retargets: Object.freeze([]), scripts: scripts() });
}

function retarget(ctx: DifficultyContext, bits: number): Retarget {
  const parent = ctx.blocks.at(-1)!;
  const first = ctx.blocks[parent.height - 15]!;
  const span = parent.time - first.time;
  const clampedSpan = Math.max(2400, Math.min(38400, span));
  const target = bitsToTarget(parent.bits) * BigInt(clampedSpan) / 9600n;
  return Object.freeze({ height: parent.height + 1, span, clampedSpan, bits,
    factor: difficultyRatio(parent.bits, bits), capped: target > DIFFICULTY_PARAMS.powLimit });
}

export function difficultyMine(ctx: DifficultyContext, hashrate: number): DifficultyContext {
  const node = ctx.nodes[0]!;
  const height = tip(node).height + 1;
  const miner = height >= 97 ? 'warp miner' : 'miners';
  const template = buildBlockTemplate(node, { payoutScript: ctx.scripts[miner] });
  const minimum = parentMtp(node, node.tipHash) + 1;
  const mined = mineTimed(template, { start: ctx.blocks.at(-1)!.clock, hashrate,
    // Honest mining uses MTP + 1, not the fixed-height template time used by earlier milestones.
    // The attack's high block hits the future-time equality exactly; other blocks use the lowest time.
    chooseTime: clock => miner === 'miners' ? Math.max(minimum, clock)
      : height % 16 === 15 ? clock + MAX_FUTURE_BLOCK_TIME : minimum });
  const broadcast = ctx.nodes.map(n => acceptBlock(setClock(n, mined.clock), mined.raw));
  if (!broadcast[0]!.result.ok) throw new Error(`Honest node rejected mining: ${broadcast[0]!.result.code}`);
  const block = Object.freeze({ height, hash: mined.hash, bits: template.bits!,
    difficulty: difficultyRatio(DIFFICULTY_PARAMS.bits, template.bits!), hashrate, miner,
    nonce: mined.nonce, tries: mined.tries, clock: mined.clock, time: mined.time });
  return Object.freeze({ ...ctx, nodes: Object.freeze(broadcast.map(r => r.node)),
    results: Object.freeze(broadcast.map(r => r.result)), blocks: Object.freeze([...ctx.blocks, block]),
    retargets: Object.freeze([...ctx.retargets,
      ...(height % 16 === 0 ? [retarget(ctx, block.bits)] : [])]) });
}

function periods(ctx: DifficultyContext): readonly DifficultyPeriod[] {
  return Object.freeze(Array.from({ length: 9 }, (_, period) => {
    const blocks = ctx.blocks.filter(b => Math.floor(b.height / 16) === period);
    const first = blocks[0];
    const last = blocks.at(-1);
    const gaps = blocks.length - 1;
    // Compare first to last within the same period; incomplete rows show only measured gaps.
    return Object.freeze({ period, first: period * 16, last: period * 16 + 15, count: blocks.length,
      hashrate: period === 0 ? 256 : period < 3 ? 512 : 32, bits: first?.bits ?? null,
      difficulty: first?.difficulty ?? null,
      realMinutes: gaps > 0 ? (last!.clock - first!.clock) / gaps / 60 : null,
      headerMinutes: gaps > 0 ? (last!.time - first!.time) / gaps / 60 : null });
  }));
}

export function difficultyStep(
  ctx: DifficultyContext, phase: string, milestone: boolean, summary: string,
  block?: DifficultyBlock, checks: readonly DifficultyCheck[] = [],
): DifficultyStep {
  const nodes = ctx.nodes.map((node, i) => {
    const head = tip(node);
    const result = ctx.results[i];
    return Object.freeze({ name: `N${i + 1}`, rules: i === 0 ? "today's rules" : "with testnet4's fix",
      height: head.height, hash: head.hash, bits: head.block.header.bits,
      difficulty: difficultyRatio(DIFFICULTY_PARAMS.bits, head.block.header.bits), ok: result?.ok ?? true,
      code: result && !result.ok ? result.code : 'accepted' });
  });
  return Object.freeze({ id: milestone ? phase : `mining-${block!.height}`, phase, milestone, summary,
    nodes: Object.freeze(nodes), periods: periods(ctx), retargets: ctx.retargets,
    checks: Object.freeze([...checks]), ...(block ? { block } : {}) });
}
