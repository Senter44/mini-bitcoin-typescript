import { acceptBlock, tip } from './chain.js';
import type { NodeState } from './chain.js';
import { mineTimed, parentMtp, setClock } from './clock.js';
import { buildBlockTemplate } from './miner.js';
import { MAX_FUTURE_BLOCK_TIME } from './params.js';

export type DifficultyCheck = Readonly<{
  name: string; code: string; ok: boolean; unchanged: boolean; hash: string;
}>;

function check(name: string, node: NodeState, raw: Uint8Array, hash: string): DifficultyCheck {
  const before = { blocks: node.blocks, tip: node.tipHash, clock: node.clock, mempool: node.mempool };
  const response = acceptBlock(node, raw);
  return Object.freeze({ name, ok: response.result.ok,
    code: response.result.ok ? 'accepted' : response.result.code, hash,
    // Even acceptance returns a new node: these probes never replace the saved story snapshot.
    unchanged: before.blocks === node.blocks && before.tip === node.tipHash
      && before.clock === node.clock && before.mempool === node.mempool });
}

export function difficultyChecks(node: NodeState, payoutScript: Uint8Array): readonly DifficultyCheck[] {
  const template = buildBlockTemplate(node, { payoutScript });
  const clock = node.clock!;
  const mine = (bits: number, time: number) => mineTimed({ ...template, bits },
    { start: clock, hashrate: 256, chooseTime: () => time });
  const normalTime = Math.max(clock, parentMtp(node, node.tipHash) + 1);
  const wrongBits = mine(tip(node).block.header.bits, normalTime);
  const aboveLimit = mine(0x2100ffff, normalTime);
  const old = mine(template.bits!, parentMtp(node, node.tipHash));
  const future = mine(template.bits!, clock + MAX_FUTURE_BLOCK_TIME + 1);
  return Object.freeze([
    check('Use the previous bits', node, wrongBits.raw, wrongBits.hash),
    check('Exceed the proof-of-work limit', node, aboveLimit.raw, aboveLimit.hash),
    check('Time equals MTP', node, old.raw, old.hash),
    check('Time is 7201 seconds ahead', node, future.raw, future.hash),
    // The identical bytes become acceptable when only the receiving clock changes.
    check('Advance the clock one second', setClock(node, clock + 1), future.raw, future.hash),
  ]);
}
