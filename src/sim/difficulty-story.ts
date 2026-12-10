import { difficultyChecks } from './difficulty-checks.js';
import { difficultyContext, difficultyMine, difficultyStep } from './difficulty-data.js';
import type { DifficultyContext, DifficultyStep } from './difficulty-data.js';
export type { DifficultyBlock, DifficultyNode, DifficultyPeriod, DifficultyStep, Retarget }
  from './difficulty-data.js';
export type { DifficultyCheck } from './difficulty-checks.js';

const stages = Object.freeze([
  [15, 'steady', 256], [31, 'faster', 512], [47, 'adjusted', 512], [63, 'crash', 32],
  [79, 'clamped', 32], [95, 'recovered', 32], [111, 'warp', 32], [112, 'boundary', 32],
  [143, 'runaway', 32], [144, 'final', 32],
] as const);

function summary(ctx: DifficultyContext, phase: string): string {
  const block = ctx.blocks.at(-1)!;
  const difficulty = `×${block.difficulty.toFixed(2)}`;
  switch (phase) {
    case 'steady': return `Steady miners find blocks at difficulty ${difficulty}.`;
    case 'faster': return `Miners join: ${block.hashrate} tries per ten minutes.`;
    case 'adjusted': return `The adjustment responds: difficulty is ${difficulty}.`;
    case 'crash': return `Most miners leave; only ${block.hashrate} tries per ten minutes remain.`;
    case 'clamped': return 'Recovery is limited: difficulty changes by ' +
      `×${ctx.retargets.at(-1)!.factor.toFixed(2)}.`;
    case 'recovered': return `Another adjustment brings difficulty to ${difficulty}.`;
    case 'warp': return 'The warp miner separates header time from real time; both nodes accept.';
    case 'boundary': return `The boundary lowers difficulty to ${difficulty}; ` +
      'the fixed node rejects the time warp.';
    case 'runaway': return `The attack continues at ${difficulty}; ` +
      'the fixed node cannot follow unknown parents.';
    default: return ctx.retargets.at(-1)!.capped
      ? `Difficulty ${difficulty} reaches the easiest target; header time still trails reality.`
      : `Difficulty ${difficulty}; header time trails reality by ` +
        `${((block.clock - block.time) / 3600).toFixed(2)} hours.`;
  }
}

export function* difficultySteps(): Generator<DifficultyStep> {
  let ctx = difficultyContext();
  let snapshot = ctx.nodes[0]!;
  yield difficultyStep(ctx, 'start', true,
    `Both nodes share genesis at difficulty ×${ctx.blocks[0]!.difficulty.toFixed(2)}.`);
  for (let height = 1; height <= 144; height++) {
    const [end, phase, hashrate] = stages.find(([end]) => height <= end)!;
    ctx = difficultyMine(ctx, hashrate);
    if (height === 31) snapshot = ctx.nodes[0]!;
    // Yield exactly once per mined block; UI history keeps just the named stage endpoints.
    yield difficultyStep(ctx, phase, height === end, summary(ctx, phase), ctx.blocks.at(-1)!);
  }
  yield difficultyStep(ctx, 'checks', true,
    'Rule probes explain target, median, and temporary future-time rejection.',
    undefined, difficultyChecks(snapshot, ctx.scripts.miners));
}

export function runDifficulty(): readonly DifficultyStep[] { return Object.freeze([...difficultySteps()]); }
