import { bytesToHex } from '../bytes.js';
import type { HtlcStep } from './htlc-data.js';
import type { HtlcSample } from './htlc-trace.js';

function traceResult(sample: HtlcSample) {
  return Object.freeze({ tx: sample.name, witness: sample.witness, steps: sample.trace.length,
    skipped: Object.freeze(sample.trace.filter(s => s.skipped).map(s => s.index)),
    stackSizes: Object.freeze(sample.trace.map(s => s.stack.length)),
    finalStack: Object.freeze(sample.trace.at(-1)!.stack.map(bytesToHex)) });
}
/** Compact measured rows, shared by the CLI report and regression tests; no fixture data is imported. */
export function htlcResults(steps: readonly HtlcStep[]) {
  const final = steps.at(-1)!;
  const milestones = steps.filter(s => s.milestone);
  const samples = milestones.flatMap(s => s.samples);
  return Object.freeze({ people: final.people, htlcs: final.htlcs,
    payments: Object.freeze(milestones.flatMap(s => s.payments).map(p =>
      [p.name, p.txid, p.vsize, p.weight, p.fee, p.rate, p.outputs, p.witness])),
    blocks: Object.freeze(milestones.flatMap(s => s.blocks).map(b =>
      [b.height, b.txids.map(id => id.slice(0, 12)), b.fees, b.label])),
    tries: Object.freeze(milestones.flatMap(s => s.tries).map(t => [t.label, t.height, t.code, t.reason,
      t.detail, t.payment.txid, t.payment.vsize, t.payment.weight, t.payment.fee])),
    final: Object.freeze({ height: final.height, tipHash: final.tipHash, balances: final.balances }),
    trace: Object.freeze({ claim: traceResult(samples.find(s => s.name === 'Carol claims BC1')!),
      refund: traceResult(samples.find(s => s.name === 'Bob refunds BC2')!) }),
  });
}
