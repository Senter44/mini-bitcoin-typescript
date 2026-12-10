import { upgradeSteps } from '../src/index.js';
import type { UpgradeStep } from '../src/index.js';

function printStep(step: UpgradeStep): void {
  console.log(`\n${step.id}: ${step.summary}`);
  for (const row of step.periods.filter(p => p.cells.length > 0)) {
    console.log(`  period ${row.period}: ${row.count}/16 ${row.state}`);
  }
  if (step.block) {
    const b = step.block;
    const leading = b.hash.match(/^0*/u)![0];
    console.log(`  block ${b.label}: [${leading}]${b.hash.slice(leading.length)}`);
    console.log(`    nonce ${b.nonce}; ${b.tries} tries; ${b.weight} WU`);
    console.log(`    ${b.bytes} bytes with witness; ${b.strippedBytes} without witness`);
  }
  if (step.payment) {
    const p = step.payment;
    console.log(`  payment txid: ${p.txid}\n  wtxid: ${p.wtxid}`);
    console.log(`    N1: ${p.bytes} bytes; N3: ${p.strippedBytes} bytes; same txid`);
    console.log(`    fee ${p.fee} sat; change ${p.change} sat`);
  }
  for (const e of step.events) console.log(`  ${e.node} ${e.kind} ${e.ok ? '✓' : '✗'} ${e.code}`);
  for (const n of step.nodes) {
    const rules = n.ruleset === 'legacy' ? 'old rules' : 'new rules';
    console.log(`  ${n.name} ${n.ok ? '✓' : '✗'} tip ${n.height} ${n.hash.slice(0, 12)}; ` +
      `${rules}; ${n.state ?? '—'}`);
    console.log(`    Bob ${n.bob} sat; ${n.confirmations} confirmation${n.confirmations === 1 ? '' : 's'}`);
    if (n.dropped) console.log(`    ${n.dropped} dropped; ${n.added} added; ${n.returned} returned`);
  }
  for (const c of step.cheats) console.log(`  ${c.target} ✗ ${c.name}: ${c.code}`);
}

export function showUpgrade(): void {
  for (const step of upgradeSteps()) if (step.milestone) printStep(step);
}
