import { difficultySteps } from '../src/index.js';
import type { DifficultyStep } from '../src/index.js';

// "4.00× easier" reads better than "×0.25 harder" for a learner.
function direction(factor: number): string {
  return factor >= 1 ? `${factor.toFixed(2)}× harder` : `${(1 / factor).toFixed(2)}× easier`;
}

function printStep(step: DifficultyStep): void {
  console.log(`\n${step.id}: ${step.summary}`);
  const period = Math.min(8, Math.floor((step.block?.height ?? step.nodes[0]!.height) / 16));
  const row = step.periods[period]!;
  console.log(`  blocks ${row.first}-${row.last}; hashrate ${row.hashrate} tries / 600 s; ` +
    `bits 0x${row.bits?.toString(16)}; difficulty ×${row.difficulty?.toFixed(2)}`);
  console.log(`  minutes between blocks: real ${row.realMinutes?.toFixed(2) ?? 'pending'}; ` +
    `header ${row.headerMinutes?.toFixed(2) ?? 'pending'}`);
  for (const n of step.nodes) {
    console.log(`  ${n.name} ${n.ok ? '✓' : '✗'} ${n.rules}; tip ${n.height}; ` +
      `difficulty ×${n.difficulty.toFixed(2)}; ${n.code}`);
  }
  if (step.block) {
    const b = step.block;
    console.log(`  block ${b.height}: ${b.hash}; bits 0x${b.bits.toString(16)}; ${b.tries} tries`);
    if (b.height >= 96) {
      console.log(`  real ${new Date(b.clock * 1000).toISOString()}; ` +
        `header ${new Date(b.time * 1000).toISOString()}; gap ${b.clock - b.time} seconds`);
    }
  }
  const change = step.retargets.at(-1);
  if (change) console.log(`  retarget ${change.height}: ${direction(change.factor)}; ` +
    `span ${change.span} -> ${change.clampedSpan} seconds${change.capped ? '; easiest target reached' : ''}`);
  for (const c of step.checks) console.log(`  ${c.ok ? '✓' : '✗'} ${c.name}: ${c.code}`);
}

export function showDifficulty(): void {
  for (const step of difficultySteps()) if (step.milestone) printStep(step);
}
