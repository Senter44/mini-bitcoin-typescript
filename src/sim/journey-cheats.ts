import { checkProofOfWork, parseBlock } from '../block.js';
import { serializeTransaction } from '../transaction.js';
import type { Transaction } from '../transaction.js';
import { acceptBlock, acceptTransaction, tip } from './chain.js';
import { buildBlockTemplate, mineBlock, serializeBlock } from './miner.js';
import { coinsFor } from './utxo.js';
import type { Spendable } from './utxo.js';
import { buildPayment, signPayment } from './wallet.js';
import type { JourneyContext, CheatView } from './journey-data.js';

function testCheat(ctx: JourneyContext, name: string, raw: Uint8Array, block = false): CheatView {
  const node = ctx.nodes[0]!;
  const response = block ? acceptBlock(node, raw) : acceptTransaction(node, raw);
  if (response.result.ok) throw new Error(`Cheat unexpectedly accepted: ${name}`);
  return Object.freeze({ name, ok: false, code: response.result.code,
    reason: response.result.reason, unchanged: response.node === node });
}

function unsignedOptions(ctx: JourneyContext) {
  return { amount: 100000n, rate: 2n,
    payeeScript: ctx.people.bob.script, changeScript: ctx.people.alice.script };
}

export function journeyCheats(ctx: JourneyContext, original: Spendable): readonly CheatView[] {
  const node = ctx.nodes[0]!;
  const options = unsignedOptions(ctx);
  const spentAgain = signPayment(buildPayment([original], options), ctx.people.alice.key);
  const change = coinsFor(tip(node).utxos, ctx.people.alice.script);
  const payment = buildPayment(change, options);
  const valid = signPayment(payment, ctx.people.alice.key);
  const tampered: Transaction = { ...valid, outputs: valid.outputs.map((o, i) =>
    i === 0 ? { ...o, value: o.value + 1n } : o) };
  const template = buildBlockTemplate(node, { payoutScript: ctx.people.one.script });
  const overpay = mineBlock({ ...template, fees: template.fees + 1n });
  const block = parseBlock(mineBlock(template));
  let header = block.header;
  while (checkProofOfWork(header, node.params.powLimit)) header = { ...header, nonce: header.nonce + 1 };
  const young = coinsFor(tip(node).utxos, ctx.people.two.script).filter(c => c.coin.height === 112);
  const immature = signPayment(buildPayment(young, { ...options, changeScript: ctx.people.two.script }),
    ctx.people.two.key);
  const duplicate = { ...valid, inputs: [...valid.inputs, ...valid.inputs] };
  const double = mineBlock({ ...template, transactions: [valid, valid], fees: payment.fee * 2n });
  return Object.freeze([
    testCheat(ctx, 'Spend Alice\'s old coin', serializeTransaction(spentAgain)),
    testCheat(ctx, 'Change Bob\'s output after signing', serializeTransaction(tampered)),
    testCheat(ctx, 'Coinbase pays one satoshi too much', overpay, true),
    testCheat(ctx, 'Nonce misses the target', serializeBlock({ ...block, header }), true),
    testCheat(ctx, 'Spend an immature coinbase', serializeTransaction(immature)),
    testCheat(ctx, 'List the same input twice', serializeTransaction(duplicate)),
    testCheat(ctx, 'Spend one coin twice in a block', double, true),
  ]);
}
