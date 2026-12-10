import { expect, it } from 'vitest';
import {
  signals, medianTimePast, nextState, blockVersion, UPGRADE_PARAMS, ALWAYS_ACTIVE, NEVER_ACTIVE,
} from '../src/index.js';

const deployment = UPGRADE_PARAMS.segwit;
const boundary = { count: 0, previousMtp: deployment.startTime, nextHeight: 16 };

it.each([
  [0x20000002, true], [0x60000002, false], [0xe0000002, false], [4, false], [0x20000000, false],
])('counts only versionbits signalling for %i, including signed int32', (version, expected) => {
  expect(signals(Number(version), 1)).toBe(expected);
  expect(signals(Number(version) | 0, 1)).toBe(expected);
});

it('uses the latest eleven timestamps and the upper median near genesis', () => {
  const g = UPGRADE_PARAMS.genesisTime;
  for (const [height, delta] of [[0, 0], [1, 600], [2, 600], [5, 1800], [10, 3000], [15, 6000]]) {
    const times = Array.from({ length: height! + 1 }, (_, i) => g + i * 600);
    expect(medianTimePast(times)).toBe(g + delta!);
  }
  expect(medianTimePast([9, 1, 8, 2])).toBe(8);
});

it('covers every state transition and equality, following Core lock-in before timeout', () => {
  expect(nextState('DEFINED', { ...boundary, previousMtp: deployment.startTime - 1 }, deployment))
    .toBe('DEFINED');
  expect(nextState('DEFINED', boundary, deployment)).toBe('STARTED');
  expect(nextState('STARTED', { ...boundary, count: 11 }, deployment)).toBe('STARTED');
  expect(nextState('STARTED', { ...boundary, count: 12 }, deployment)).toBe('LOCKED_IN');
  const expired = { ...boundary, previousMtp: deployment.timeout };
  expect(nextState('STARTED', expired, deployment)).toBe('FAILED');
  expect(nextState('STARTED', { ...expired, count: 12 }, deployment)).toBe('LOCKED_IN');
  expect(nextState('LOCKED_IN', boundary, deployment)).toBe('ACTIVE');
  for (const state of ['ACTIVE', 'FAILED'] as const) {
    expect(nextState(state, { ...expired, count: 16 }, deployment)).toBe(state);
  }
  expect(nextState('DEFINED', boundary, { ...deployment, startTime: ALWAYS_ACTIVE })).toBe('ACTIVE');
  expect(nextState('DEFINED', boundary, { ...deployment, startTime: NEVER_ACTIVE })).toBe('FAILED');
});

it('reproduces SegWit and Taproot activation heights', () => {
  const segwit = { ...deployment, period: 2016, threshold: 1916 };
  expect(nextState('STARTED', { ...boundary, count: 1915, nextHeight: 479808 }, segwit)).toBe('STARTED');
  expect(nextState('STARTED', { ...boundary, count: 1916, nextHeight: 479808 }, segwit)).toBe('LOCKED_IN');
  expect(nextState('LOCKED_IN', { ...boundary, nextHeight: 481824 }, segwit)).toBe('ACTIVE');
  const taproot = { ...segwit, threshold: 1815, minActivationHeight: 709632 };
  expect(nextState('STARTED', { ...boundary, count: 1815, nextHeight: 687456 }, taproot)).toBe('LOCKED_IN');
  for (const nextHeight of [689472, 707616, 709631]) {
    expect(nextState('LOCKED_IN', { ...boundary, nextHeight }, taproot)).toBe('LOCKED_IN');
  }
  expect(nextState('LOCKED_IN', { ...boundary, nextHeight: 709632 }, taproot)).toBe('ACTIVE');
});

it('miners signal only while STARTED or LOCKED_IN and only when willing', () => {
  for (const state of ['DEFINED', 'STARTED', 'LOCKED_IN', 'ACTIVE', 'FAILED'] as const) {
    expect(blockVersion(state, 1, false)).toBe(0x20000000);
    expect(blockVersion(state, 1, true)).toBe(
      state === 'STARTED' || state === 'LOCKED_IN' ? 0x20000002 : 0x20000000);
  }
});
