import { addressToScriptPubKey, decodeAddress } from '../address.js';
import { hexToBytes } from '../bytes.js';
import { txid } from '../transaction.js';
import { createNode, tip } from './chain.js';
import { makeGenesis } from './genesis.js';
import { htlcCoin, htlcMine, htlcRecord, htlcStep, htlcTry } from './htlc-data.js';
import type { HtlcContext, HtlcStep } from './htlc-data.js';
import { htlcPlan } from './htlc-plan.js';
import { htlcSpend, withHtlcWitness } from './htlc-spend.js';
import { htlcTrace } from './htlc-trace.js';
import { SIM_PARAMS } from './params.js';
import { fundOutputs } from './timelock-data.js';
import { coinsFor } from './utxo.js';
import { buildPayment, signPayment } from './wallet.js';
export type { HtlcStep, HtlcTry, HtlcBlock } from './htlc-data.js';
export type { HtlcSample } from './htlc-trace.js';

function funding(ctx: HtlcContext) {
  const p = ctx.plan.people;
  const coin = coinsFor(tip(ctx.node).utxos, p.miner.script).find(c => c.coin.height === 1)!;
  const outputs = [p.alice, p.alice, p.bob, p.bob].map(person =>
    ({ value: 200000n, scriptPubKey: person.script }));
  return fundOutputs(coin, outputs, p.miner.script, p.miner.key);
}
function lock(ctx: HtlcContext, fundingId: string, name: keyof HtlcContext['plan']['htlcs'], vout: number) {
  const contract = ctx.plan.htlcs[name]; const sender = ctx.plan.people[contract.sender];
  const p = buildPayment([htlcCoin(ctx, fundingId, vout)], { amount: BigInt(contract.amount),
    rate: 0n, fee: 1600n, payeeScript: addressToScriptPubKey(decodeAddress(contract.address, 'regtest')),
    changeScript: sender.script });
  const tx = signPayment(p, sender.key);
  const title = `${contract.sender === 'alice' ? 'Alice' : 'Bob'} locks ${name}`;
  const label = name === 'AB1' ? 'Alice locks 100,000 for Bob' : name === 'BC1'
    ? 'Bob locks 99,000 for Carol'
    : name === 'AB2' ? 'Alice locks 50,000 for Bob' : 'Bob locks 49,500 for Carol';
  return { id: txid(tx), ctx: htlcMine(htlcRecord(ctx, title, tx, p.fee), label) };
}
function claims(ctx: HtlcContext, bcId: string) {
  const { carol, bob, mallory } = ctx.plan.people; const contract = ctx.plan.htlcs.BC1;
  const secret = hexToBytes(contract.secretHex);
  const claim = htlcSpend(bcId, contract, carol.key, carol.script, { secret });
  const w = claim.inputs[0]!.witness;
  // txid excludes the witness: these mutations all share Carol's txid, but different wtxids.
  const wrong = withHtlcWitness(claim, [w[0]!, w[1]!, new Uint8Array(32), ...w.slice(3)]);
  const flag2 = withHtlcWitness(claim, [...w.slice(0, 3), new Uint8Array([2]), w[4]!]);
  const extra = withHtlcWitness(claim, [new Uint8Array([1]), ...w]);
  const refund = (locktime: number) => htlcSpend(bcId, contract, bob.key, bob.script, { locktime });
  const tries = [htlcTry('Wrong secret', ctx, wrong, contract),
    htlcTry('Refund now (lock time 103)', ctx, refund(103), contract),
    htlcTry('Refund dated 112', ctx, refund(112), contract),
    htlcTry('Branch flag 2 instead of 1', ctx, flag2, contract),
    htlcTry('A miner mines the flag-2 claim', ctx, flag2, contract, 1500n, true),
    htlcTry('One extra witness item', ctx, extra, contract)];
  const pending = htlcRecord(ctx, 'Carol claims BC1', claim, 1500n);
  const observed = pending.node.mempool.get(txid(claim))!.tx.inputs[0]!.witness[2]!;
  const stolen = htlcSpend(bcId, contract, mallory.key, mallory.script, { secret: observed, fee: 5000n });
  tries.push(htlcTry('Mallory copies the secret, pays 5,000 sats', pending, stolen, contract, 5000n));
  return { ctx: htlcMine(pending, 'Carol reveals the secret'), tries,
    sample: htlcTrace('Carol claims BC1', claim, contract) };
}
function* firstPayment(ctx: HtlcContext, fundingId: string): Generator<HtlcStep, HtlcContext> {
  const ab = lock(ctx, fundingId, 'AB1', 0);
  yield htlcStep(ctx, ab.ctx, 'AB1', 'Alice locks 100,000 sats for Bob, expiring at 120.'); ctx = ab.ctx;
  const bc = lock(ctx, fundingId, 'BC1', 2);
  yield htlcStep(ctx, bc.ctx, 'BC1', 'Bob forwards 99,000 sats; Carol must reveal the shared secret.');
  ctx = bc.ctx;
  const claimed = claims(ctx, bc.id);
  yield htlcStep(ctx, claimed.ctx, 'claim', 'Carol reveals the secret; copying it cannot replace her key.',
    claimed.tries, [claimed.sample]); ctx = claimed.ctx;
  // Bob learns it from the confirmed witness in block 104, never from the precomputed plan.
  const secret = tip(ctx.node).block.transactions[1]!.inputs[0]!.witness[2]!;
  const bob = ctx.plan.people.bob;
  const tx = htlcSpend(ab.id, ctx.plan.htlcs.AB1, bob.key, bob.script, { secret });
  const next = htlcMine(htlcRecord(ctx, 'Bob claims AB1', tx, 1500n), 'Bob uses the same secret');
  yield htlcStep(ctx, next, 'forward-secret',
    'Bob reads block 104 and claims using Carol’s revealed secret.');
  return next;
}
function* refunds(ctx: HtlcContext, abId: string, bcId: string): Generator<HtlcStep> {
  const { bob, alice, carol } = ctx.plan.people; const { AB2, BC2 } = ctx.plan.htlcs;
  const refund = htlcSpend(bcId, BC2, bob.key, bob.script, { locktime: 111 });
  const early = htlcTry('Refund dated 111, one block early', ctx, refund, BC2);
  const boundary = htlcMine(ctx, 'Carol is offline');
  yield htlcStep(ctx, boundary, 'boundary', 'Expiry 111 first permits Bob’s refund in block 112.', [early]);
  ctx = boundary;
  const late = htlcSpend(bcId, BC2, carol.key, carol.script, { secret: hexToBytes(BC2.secretHex) });
  const race = htlcTry('Carol claims late, before Bob refunds', ctx, late, BC2);
  const refunded = htlcMine(htlcRecord(ctx, 'Bob refunds BC2', refund, 1500n), 'Bob takes back 49,500');
  const tries = [race, htlcTry('Carol claims after the refund', refunded, late, BC2),
    htlcTry('Alice refunds now (lock time 112)', refunded,
      htlcSpend(abId, AB2, alice.key, alice.script, { locktime: 112 }), AB2),
    htlcTry('Alice uses a final sequence', refunded,
      htlcSpend(abId, AB2, alice.key, alice.script, { locktime: 116, sequence: 0xffffffff }), AB2)];
  yield htlcStep(ctx, refunded, 'refund-bob', 'Bob refunds first; Alice still has to wait.', tries,
    [htlcTrace('Bob refunds BC2', refund, BC2)]); ctx = refunded;
  while (tip(ctx.node).height < 116) {
    const next = htlcMine(ctx, 'waiting for 116');
    yield htlcStep(ctx, next, 'waiting', 'Alice waits for her later refund boundary.'); ctx = next;
  }
  const tx = htlcSpend(abId, AB2, alice.key, alice.script, { locktime: 116 });
  const next = htlcMine(htlcRecord(ctx, 'Alice refunds AB2', tx, 1500n), 'Alice takes back 50,000');
  yield htlcStep(ctx, next, 'refund-alice',
    'Alice refunds in block 117; both offline-route coins are recovered.');
}
function* secondPayment(ctx: HtlcContext, fundingId: string): Generator<HtlcStep> {
  const ab = lock(ctx, fundingId, 'AB2', 1);
  yield htlcStep(ctx, ab.ctx, 'AB2', 'A second route locks 50,000 sats, expiring at 116.'); ctx = ab.ctx;
  const bc = lock(ctx, fundingId, 'BC2', 3);
  yield htlcStep(ctx, bc.ctx, 'BC2', 'Bob forwards 49,500 sats, with the earlier expiry 111.'); ctx = bc.ctx;
  while (tip(ctx.node).height < 110) {
    const next = htlcMine(ctx, 'Carol is offline');
    yield htlcStep(ctx, next, 'offline', 'Carol stays offline; no secret appears.'); ctx = next;
  }
  yield* refunds(ctx, ab.id, bc.id);
}
export function* htlcSteps(): Generator<HtlcStep> {
  const plan = htlcPlan();
  let ctx: HtlcContext = Object.freeze({ plan, node: createNode(SIM_PARAMS, makeGenesis(SIM_PARAMS)),
    payments: Object.freeze([]), blocks: Object.freeze([]) });
  for (let h = 1; h <= 100; h++) {
    const next = htlcMine(ctx, 'setup');
    yield htlcStep(ctx, next, 'setup', 'The miner prepares mature coins for Alice and Bob.', [], [], false);
    ctx = next;
  }
  const funded = funding(ctx);
  const next = htlcMine(htlcRecord(ctx, 'funding', funded.tx, funded.fee), 'funding');
  yield htlcStep(ctx, next, 'funding', 'Alice and Bob each receive two 200,000-sat coins.');
  ctx = yield* firstPayment(next, txid(funded.tx));
  yield* secondPayment(ctx, txid(funded.tx));
}
export function runHtlc(): readonly HtlcStep[] { return Object.freeze([...htlcSteps()]); }
