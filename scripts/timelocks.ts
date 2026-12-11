import { timelockSteps } from '../src/index.js';
import type { TimelockStep } from '../src/index.js';

function printStep(step: TimelockStep): void {
  console.log(`\n${step.phase}: ${step.summary}`);
  console.log(`  height ${step.beforeHeight} -> ${step.height}; parent median ${step.mtp}`);
  for (const p of step.payments) {
    console.log(`  ${p.name}: ${p.txid}`);
    console.log(`    ${p.vsize} vB; ${p.weight} WU; fee ${p.fee} sat; ${p.rate} sat/vB`);
  }
  if (step.phase === 'setup') console.log('  blocks 1-100: miner coinbase only');
  for (const b of step.blocks.filter(b => b.height >= 101)) {
    console.log(`  block ${b.height}: ${b.contents.join(', ')} (${b.weight} WU)`);
  }
  console.log(`  pending: ${step.mempool.join(', ') || 'empty'}`);
  if (step.phase === 'vault') console.log(`  vault: ${step.vault.address}`);
  for (const t of step.tries) {
    console.log(`  ${t.ok ? '✓' : '✗'} ${t.label} (tip ${t.height}): ${t.code}`);
    console.log(`    ${t.reason}${t.detail ? ` ${t.detail}` : ''}`);
    console.log(`    ${t.payment.vsize} vB; ${t.payment.weight} WU; fee ${t.payment.fee} sat`);
  }
}

export function showTimelocks(): void {
  for (const step of timelockSteps()) if (step.milestone) printStep(step);
}
