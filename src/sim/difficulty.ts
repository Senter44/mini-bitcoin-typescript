import { bitsToTarget, targetToBits } from '../block.js';
import type { NodeState } from './chain.js';
import { difficultyInterval } from './params.js';
import type { ChainParams } from './params.js';

export function nextTarget(lastBits: number, span: number, params: ChainParams): number {
  difficultyInterval(params);
  if (!Number.isSafeInteger(span)) throw new RangeError('Retarget span must be integral seconds');
  if (params.powNoRetargeting) return lastBits;
  const timespan = BigInt(params.powTargetTimespan);
  const actual = BigInt(span);
  const clamped = actual < timespan / 4n ? timespan / 4n
    : actual > timespan * 4n ? timespan * 4n : actual;
  // Clamp first, multiply the PARENT target, then floor-divide; cap only after division.
  const target = bitsToTarget(lastBits) * clamped / timespan;
  return targetToBits(target > params.powLimit ? params.powLimit : target);
}

export function nextWorkRequired(node: NodeState, parentHash: string): number {
  const interval = difficultyInterval(node.params);
  const parent = node.blocks.get(parentHash);
  if (!parent) throw new Error('Difficulty parent is unknown');
  if (node.params.powNoRetargeting || (parent.height + 1) % interval !== 0) {
    return parent.block.header.bits;
  }
  let first = parent;
  // Genesis starts period zero. The SAME period has interval - 1 gaps, as in Bitcoin Core.
  for (let i = 1; i < interval; i++) first = node.blocks.get(first.parent)!;
  return nextTarget(parent.block.header.bits,
    parent.block.header.timestamp - first.block.header.timestamp, node.params);
}

export function difficultyRatio(startBits: number, bits: number): number {
  const start = bitsToTarget(startBits);
  const target = bitsToTarget(bits);
  if (start === 0n || target === 0n) throw new RangeError('Difficulty needs positive targets');
  // Scale in BigInt before conversion; display arithmetic never feeds consensus target math.
  return Number(start * 1000000000000n / target) / 1000000000000;
}
