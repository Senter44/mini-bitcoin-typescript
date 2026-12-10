import { ALWAYS_ACTIVE, NEVER_ACTIVE } from './params.js';
import type { Deployment } from './params.js';

export type DeploymentState = 'DEFINED' | 'STARTED' | 'LOCKED_IN' | 'ACTIVE' | 'FAILED';

export function medianTimePast(times: readonly number[]): number {
  if (!times.length) throw new RangeError('MTP needs at least one timestamp');
  // Newest last; near genesis use fewer than eleven and the upper median for even lengths.
  const sorted = times.slice(-11).sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}

export function signals(version: number, bit: number): boolean {
  // JS bitwise operators use signed int32, just like parseHeader's version field.
  return (version & 0xe0000000) === 0x20000000 && (version & (1 << bit)) !== 0;
}

export function nextState(
  previous: DeploymentState,
  boundary: Readonly<{ count: number; previousMtp: number; nextHeight: number }>,
  deployment: Deployment,
): DeploymentState {
  if (deployment.startTime === ALWAYS_ACTIVE) return 'ACTIVE';
  if (deployment.startTime === NEVER_ACTIVE) return 'FAILED';
  const { count, previousMtp, nextHeight } = boundary;
  switch (previous) {
    case 'DEFINED': return previousMtp >= deployment.startTime ? 'STARTED' : 'DEFINED';
    case 'STARTED':
      // Follow Core: lock-in beats timeout in the same period, unlike BIP 9's original text.
      if (count >= deployment.threshold) return 'LOCKED_IN';
      return previousMtp >= deployment.timeout ? 'FAILED' : 'STARTED';
    case 'LOCKED_IN': return nextHeight >= deployment.minActivationHeight ? 'ACTIVE' : 'LOCKED_IN';
    default: return previous;
  }
}

export function blockVersion(state: DeploymentState | null, bit: number, wantsToSignal: boolean): number {
  return 0x20000000 | (wantsToSignal && (state === 'STARTED' || state === 'LOCKED_IN') ? 1 << bit : 0);
}
