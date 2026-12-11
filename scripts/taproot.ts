import { taprootSteps } from '../src/index.js';
import type { TaprootStep } from '../src/index.js';

function printStep(step: TaprootStep): void {
  console.log(`\n${step.id}: ${step.summary}`);
  if (step.id === 'keys') {
    for (const key of step.keys) console.log(`  ${key.name}: ${key.x} (${key.y} y)`);
  }
  if (step.id === 'tree') {
    step.tree.leafHashes.forEach((hash, i) => console.log(`  leaf ${i === 0 ? 'A' : 'B'}: ${hash}`));
    console.log(`  root: ${step.tree.root}`);
  }
  if (step.id === 'address') {
    console.log(`  Alice + tweak ${step.tweak}\n  output key ${step.outputKey}, parity ${step.parity}`);
    console.log(`  ${step.address}`);
  }
  if (step.id === 'funded') {
    const f = step.funding!;
    console.log(`  ${f.txid}; ${f.vsize} vB; fee ${f.fee} sat; change ${f.change} sat`);
    console.log(`  block ${f.height}: ${f.blockHash}`);
  }
  const spend = step.spends.find(s => s.name === step.id);
  if (spend) {
    console.log(`  ✓ ${spend.txid}; witness [${spend.witness.join(', ')}] bytes`);
    console.log(`  ${spend.weight} WU; ${spend.vsize} vB; fee ${spend.fee} sat; ` +
      `Bob gets ${spend.received} sat`);
    console.log(`  block ${spend.height}: ${spend.blockHash}\n  reveals: ${spend.reveal.explanation}`);
  }
  if (step.id === 'sizes') {
    const c = step.comparison!;
    console.log(`  P2WPKH ${c.vsize} vB (${c.signatureLength}-byte ECDSA signature item); ` +
      step.spends.map(s => `${s.name} ${s.vsize} vB`).join('; '));
    console.log('  Leaves cost more; combining keys with MuSig2 is not built here.');
  }
  if (step.id === 'checks') {
    for (const c of step.checks) console.log(`  ✗ ${c.name}: ${c.code}\n    ${c.reason}`);
  }
}

export function showTaproot(): void {
  for (const step of taprootSteps()) if (step.milestone) printStep(step);
}
