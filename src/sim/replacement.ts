import { reject } from './result.js';
import type { Check } from './result.js';

export const INCREMENTAL_RELAY_RATE = 1n;
export const MAX_REPLACEMENT_CANDIDATES = 100;
export type Chunk = Readonly<{ fee: bigint; size: bigint }>;
type DiagramOrder = 'better' | 'worse' | 'equal' | 'unordered';
const plus = (a: Chunk, b: Chunk): Chunk => ({ fee: a.fee + b.fee, size: a.size + b.size });

/** Core CompareChunks: cumulative breakpoints, interpolated with exact cross products. */
export function compareDiagrams(next: readonly Chunk[], old: readonly Chunk[]): DiagramOrder {
  const chunks = [next, old] as const;
  const indices = [0, 0];
  const total: Chunk[] = [{ fee: 0n, size: 0n }, { fee: 0n, size: 0n }];
  const better = [false, false];
  const point = (d: number) => plus(total[d]!, chunks[d]![indices[d]!]!);
  const advance = (d: number) => { total[d] = point(d); indices[d]!++; };
  for (;;) {
    const done0 = indices[0] === next.length; const done1 = indices[1] === old.length;
    if (done0 && done1) break;
    const u = done0 ? 1 : done1 ? 0 : point(0).size > point(1).size ? 1 : 0;
    const other = 1 - u; const p = point(u); const a = total[other]!;
    const ap = { fee: p.fee - a.fee, size: p.size - a.size };
    let cmp = ap.fee; // A finished diagram continues flat, including beyond its last size.
    if (!done0 && !done1) {
      const b = point(other);
      cmp = ap.fee * (b.size - a.size) - (b.fee - a.fee) * ap.size;
      if (b.size === p.size) advance(other);
    }
    if (cmp > 0n) better[u] = true;
    if (cmp < 0n) better[other] = true;
    advance(u);
    if (better[0] && better[1]) return 'unordered';
  }
  return better[0] ? 'better' : better[1] ? 'worse' : 'equal';
}

type Entry = Readonly<{ fee: bigint; weight: number }>;
export function checkReplacement(candidate: Entry, conflicts: readonly Entry[]): Check {
  // No unconfirmed chains here: every distinct conflicting payment is its own cluster.
  if (conflicts.length > MAX_REPLACEMENT_CANDIDATES) {
    return reject('too many potential replacements', 'More than 100 conflicting clusters.');
  }
  const fees = conflicts.reduce((sum, c) => sum + c.fee, 0n);
  if (candidate.fee < fees) {
    return reject('insufficient fee', `Pays ${candidate.fee} sat, less than the ${fees} sat it replaces.`);
  }
  // Rules 3 AND 4 apply. Equality at extra = incremental rate * replacement vsize passes.
  const size = BigInt(Math.ceil(candidate.weight / 4));
  const need = INCREMENTAL_RELAY_RATE * size;
  if (candidate.fee - fees < need) {
    return reject('insufficient fee', `Extra fee ${candidate.fee - fees} sat is below the ${need} sat needed`
      + ` (${INCREMENTAL_RELAY_RATE} sat/vB × ${size} vB).`);
  }
  const old = conflicts.map(c => ({ fee: c.fee, size: BigInt(c.weight) })).sort((a, b) => {
    const delta = a.fee * b.size - b.fee * a.size;
    return delta === 0n ? 0 : delta > 0n ? -1 : 1;
  });
  // Rate diagrams use WEIGHT, not rounded vsize; equal is not an improvement.
  if (compareDiagrams([{ fee: candidate.fee, size: BigInt(candidate.weight) }], old) !== 'better') {
    return reject('replacement-failed', 'insufficient feerate: does not improve feerate diagram');
  }
  return { ok: true };
}
