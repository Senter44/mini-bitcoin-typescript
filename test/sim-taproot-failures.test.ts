import { expect, it, vi } from 'vitest';
import * as chain from '../src/sim/chain.js';
import * as verification from '../src/verify-input.js';
import { makeGenesis } from '../src/sim/genesis.js';
import { SIM_PARAMS } from '../src/sim/params.js';
import { reject } from '../src/sim/result.js';
import { taprootChecks } from '../src/sim/taproot-checks.js';
import { taprootPlan, taprootPaths } from '../src/sim/taproot-data.js';
import { taprootSteps } from '../src/sim/taproot-story.js';
import { buildTaprootSpend } from '../src/sim/taproot-wallet.js';

it('stops the story and propagates node rejections for blocks and funding payments', () => {
  const block = vi.spyOn(chain, 'acceptBlock').mockImplementation(node =>
    ({ node, result: reject('test-reject', 'Forced block rejection') }));
  try { expect(() => [...taprootSteps()]).toThrow('Forced block rejection'); }
  finally { block.mockRestore(); }
  const transaction = vi.spyOn(chain, 'acceptTransaction').mockImplementation(node =>
    ({ node, result: reject('test-reject', 'Forced payment rejection') }));
  try { expect(() => [...taprootSteps()]).toThrow('Forced payment rejection'); }
  finally { transaction.mockRestore(); }
});

it('never reports a successful cheat as rejected, including disagreement between node and verifier', () => {
  const plan = taprootPlan();
  const node = chain.createNode(SIM_PARAMS, makeGenesis(SIM_PARAMS));
  const coins = [0, 1, 2].map(vout => ({ outpoint: 'ab'.repeat(32) + ':' + vout,
    coin: { value: 100000000n, scriptPubKey: plan.script, height: 101, coinbase: false, order: 1 } }));
  const txs = taprootPaths(plan).map((path, i) =>
    buildTaprootSpend(coins[i]!, plan.people.bob.script, 10n, path).tx);
  const response = vi.spyOn(chain, 'acceptTransaction')
    .mockImplementation(n => ({ node: n, result: { ok: true } }));
  try { expect(() => taprootChecks(node, plan, coins, txs)).toThrow(/unexpectedly accepted/); }
  finally { response.mockRestore(); }
  const detail = vi.spyOn(verification, 'verifySpend').mockReturnValue({ ok: true });
  try { expect(() => taprootChecks(node, plan, coins, txs)).toThrow(/unexpectedly accepted/); }
  finally { detail.mockRestore(); }
});
