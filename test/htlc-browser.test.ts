import { expect, it, vi } from 'vitest';
vi.mock('node:crypto', () => import('../playground/node-crypto-browser.js'));
import { runHtlc } from '../src/sim/htlc-story.js';
import { htlcResults } from '../src/sim/htlc-results.js';
import { createHash } from '../playground/node-crypto-browser.js';
import { readFixture } from './script-fixtures.js';

it('replays the entire HTLC route with synchronous browser hashes', () => {
  const expected = (readFixture('scripts') as { story: Record<string, unknown> }).story;
  const result = htlcResults(runHtlc());
  for (const name of ['people', 'htlcs', 'payments', 'blocks', 'tries', 'final']) {
    expect(result[name as keyof typeof result], name).toEqual(expected[name]);
  }
  const traces = expected.trace as Record<string, unknown>;
  expect(result.trace.claim).toEqual(traces.claim);
  expect(result.trace.refund).toEqual(traces.refund);
  expect(createHash('sha1').update(new Uint8Array()).digest()).toHaveLength(20);
}, 60000);
