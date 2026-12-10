import { journeySteps } from '../src/index.js';
import type { JourneyStep } from '../src/index.js';

function markedHash(hash: string): string {
  const leading = hash.match(/^0*/u)![0];
  return `[${leading}]${hash.slice(leading.length)}`;
}

function printStep(step: JourneyStep): void {
  console.log(`\n${step.id} | ${step.actor}: ${step.summary}`);
  for (const [name, value] of Object.entries(step.values)) console.log(`  ${name}: ${value}`);
  for (const payment of step.payments) {
    console.log(`  ${payment.name}: ${payment.txid}`);
    console.log(`    fee ${payment.fee} sat; ${payment.vsize} vB; change ${payment.change} sat`);
  }
  for (const block of step.blocks) {
    console.log(`  block ${block.label}: ${markedHash(block.hash)}`);
    console.log(`    nonce ${block.nonce}; ${block.tries} tries; ${block.weight} WU`);
  }
  console.log(`  ${step.nodes.map(n => `${n.name} ${n.ok ? '✓' : '✗'} tip ${n.height}`).join(' | ')}`);
  console.log(`  Bob: ${step.balances.bob} sat, ${step.confirmations} ` +
    `confirmation${step.confirmations === 1 ? '' : 's'}`);
  for (const node of step.nodes.filter(n => n.dropped.length > 0)) {
    console.log(`  ${node.name} reorg: dropped ${node.dropped.join(', ')}; added ${node.added.join(', ')}`);
    console.log(`    returned to mempool: ${node.returned.join(', ')}`);
  }
  for (const cheat of step.cheats) console.log(`  ✗ ${cheat.name}: ${cheat.code} — ${cheat.reason}`);
}

export function showJourney(): void {
  for (const step of journeySteps()) {
    if (step.id.startsWith('setup-') && step.values.milestone !== 'true') continue;
    printStep(step);
  }
}
