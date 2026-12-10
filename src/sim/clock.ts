import { bitsToTarget, blockHash, checkProofOfWork } from '../block.js';
import type { NodeState, StoredBlock } from './chain.js';
import { assembleBlock, serializeBlock } from './miner.js';
import type { BlockTemplate } from './miner.js';
import { medianTimePast } from './versionbits.js';

export function parentMtp(node: NodeState, parentHash: string): number {
  let ancestor: StoredBlock | undefined = node.blocks.get(parentHash);
  if (!ancestor) throw new Error('MTP parent is unknown');
  const times: number[] = [];
  // Walk this parent's own branch, never the active tip; near genesis use fewer than eleven.
  for (let i = 0; ancestor && i < 11; i++) {
    times.push(ancestor.block.header.timestamp);
    ancestor = node.blocks.get(ancestor.parent);
  }
  return medianTimePast(times);
}

function uint32Time(seconds: number): number {
  if (!Number.isInteger(seconds) || seconds < 0 || seconds > 0xffffffff) {
    throw new RangeError('Time must be uint32 seconds');
  }
  return seconds;
}

export function setClock(node: NodeState, seconds: number): NodeState {
  return Object.freeze({ ...node, clock: uint32Time(seconds) });
}

export function mineTimed(template: BlockTemplate, options: Readonly<{
  start: number; hashrate: number; chooseTime?: (clock: number) => number;
}>) {
  uint32Time(options.start);
  if (!Number.isFinite(options.hashrate) || options.hashrate <= 0) {
    throw new RangeError('Hashrate must be positive and finite');
  }
  const ownTarget = bitsToTarget(template.bits ?? template.params.bits);
  if (ownTarget === 0n) throw new RangeError('Mining needs a positive target');
  let tries = 0;
  for (let extraNonce = 0; extraNonce <= 0xffffffff; extraNonce++) {
    const block = assembleBlock(template, extraNonce);
    const chooseTime = options.chooseTime ?? (clock => Math.max(block.header.timestamp, clock));
    for (let nonce = 0; nonce <= 0xffffffff; nonce++) {
      tries++;
      const clock = uint32Time(options.start + Math.floor(tries * 600 / options.hashrate));
      const time = uint32Time(chooseTime(clock));
      // Changing only the timestamp leaves the coinbase and merkle root unchanged.
      const header = { ...block.header, timestamp: time, nonce };
      // Mine for its OWN bits, including deliberately above-limit blocks used by rule checks.
      if (!checkProofOfWork(header, ownTarget)) continue;
      const raw = serializeBlock({ ...block, header });
      return Object.freeze({ get raw() { return raw.slice(); }, hash: blockHash(header),
        nonce, tries, clock, time });
    }
  }
  throw new Error('Extra-nonce space exhausted');
}
