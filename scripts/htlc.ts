import { htlcSteps } from '../src/sim/htlc-story.js';
import type { HtlcStep } from '../src/sim/htlc-story.js';

function printStep(step: HtlcStep): void {
  console.log(`\n${step.phase}: ${step.summary}`);
  console.log(`  height ${step.beforeHeight} -> ${step.height}`);
  for (const p of step.payments) {
    console.log(`  ${p.name}: ${p.txid}`);
    console.log(`    ${p.vsize} vB; ${p.weight} WU; fee ${p.fee} sat; ${p.rate} sat/vB`);
  }
  for (const b of step.blocks) {
    console.log(`  block ${b.height}: ${b.txids.join(', ') || 'coinbase only'}; fees ${b.fees} sat`);
  }
  for (const t of step.tries) {
    console.log(`  ${t.code === 'accepted' ? '✓' : '✗'} ${t.label} (tip ${t.height}): ${t.code}`);
    console.log(`    ${t.reason}${t.detail ? ` ${t.detail}` : ''}`);
  }
}
export function showHtlc(): void {
  for (const step of htlcSteps()) if (step.milestone) printStep(step);
}
