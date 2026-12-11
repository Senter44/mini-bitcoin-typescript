import { expect, it } from 'vitest';
import {
  UPGRADE_PARAMS, LEGACY_PARAMS, BIG_BLOCK_PARAMS, SIM_PARAMS, createNode, makeGenesis, acceptBlock,
  acceptTransaction, buildBlockTemplate, mineBlock, tip, segwitStateForChild, upgradeNode, relayBytes,
  serializeBlockWithoutWitness, parseBlock, serializeTransaction, serializeWithoutWitness, verifySpend,
  hexToBytes, txid, hash160, concat, assembleBlock, blockWeight, rebuildMempool,
} from '../src/index.js';
import type { ChainParams, NodeState, Transaction } from '../src/index.js';
import { aliceScript, bobScript, payment, sealBlock } from './sim-helpers.js';

function nodeWith(params: ChainParams = UPGRADE_PARAMS): NodeState {
  return createNode(params, makeGenesis(params));
}

function mine(node: NodeState, signal = true): NodeState {
  const raw = mineBlock(buildBlockTemplate(node, { payoutScript: aliceScript, signal }));
  const accepted = acceptBlock(node, raw);
  expect(accepted.result.ok).toBe(true);
  return accepted.node;
}

function unsigned(node: NodeState): Transaction {
  const [id, coin] = [...tip(node).utxos][0]!;
  return { version: 2, locktime: 0,
    inputs: [{ prevTxid: hexToBytes(id.split(':')[0]!).reverse(), vout: 0,
      scriptSig: new Uint8Array(), witness: [], sequence: 0xffffffff }],
    outputs: [{ value: coin.value, scriptPubKey: bobScript }] };
}

it('stores state on each branch, not the active chain, and changes only at period boundaries', () => {
  let node = nodeWith();
  for (let h = 1; h < 16; h++) node = mine(node);
  expect(tip(node).segwit).toBe('DEFINED');
  expect(segwitStateForChild(node, node.tipHash)).toBe('STARTED');
  const fork = node;
  for (let h = 16; h <= 32; h++) node = mine(node);
  expect(tip(node).segwit).toBe('LOCKED_IN');
  let other = fork;
  for (let h = 16; h <= 32; h++) other = mine(other, false);
  for (const block of [...other.blocks.values()].filter(b => b.height >= 16)) {
    node = acceptBlock(node, serializeBlockWithoutWitness(block.block)).node;
  }
  expect(segwitStateForChild(node, other.tipHash)).toBe('STARTED');
  expect(segwitStateForChild(node, node.tipHash)).toBe('LOCKED_IN');
  for (let h = 33; h <= 48; h++) node = mine(node, false);
  expect(tip(node).segwit).toBe('ACTIVE');
  expect(tip(fork).segwit).toBe('DEFINED');
});

it('treats native and wrapped witness programs as anyone-can-spend before witness activation', () => {
  const tx = unsigned(mine(nodeWith()));
  const coin = { value: 5000000000n, scriptPubKey: aliceScript };
  expect(verifySpend(tx, 0, coin, { witness: false })).toEqual({ ok: true });
  expect(verifySpend(tx, 0, coin).ok).toBe(false);
  const input = tx.inputs[0]!;
  const changed = (scriptSig: Uint8Array) => ({ ...tx, inputs: [{ ...input, scriptSig }] });
  expect(verifySpend(changed(new Uint8Array([0])), 0, coin,
    { witness: false }).ok).toBe(true);
  expect(verifySpend(changed(new Uint8Array([0])), 0, coin,
    { witness: false, policy: true })).toEqual({ ok: true });
  expect(verifySpend(changed(new Uint8Array([0])), 0, coin)).toEqual({ ok: false,
    reason: 'Witness requires empty scriptSig' });
  const wrapped = { ...coin,
    scriptPubKey: concat(hexToBytes('a914'), hash160(aliceScript), hexToBytes('87')) };
  const push = concat(new Uint8Array([aliceScript.length]), aliceScript);
  expect(verifySpend(changed(push), 0, wrapped, { witness: false }).ok).toBe(true);
  expect(verifySpend(changed(concat(new Uint8Array([0x4c]), push)), 0, wrapped,
    { witness: false }).ok).toBe(true);
  expect(verifySpend(changed(concat(new Uint8Array([0]), push)), 0, wrapped,
    { witness: false }).ok).toBe(true);
  expect(verifySpend(changed(concat(new Uint8Array([0x4c]), push)), 0, wrapped,
    { witness: false, policy: true })).toEqual({ ok: false, policyOnly: true,
    reason: 'Data push larger than necessary' });
  expect(verifySpend(changed(concat(new Uint8Array([0]), push)), 0, wrapped,
    { witness: false, policy: true })).toEqual({ ok: true });
  for (const prefix of [0x4c, 0]) {
    expect(verifySpend(changed(concat(new Uint8Array([prefix]), push)), 0, wrapped)).toEqual({ ok: false,
      reason: 'Witness requires only-redeemscript scriptSig' });
  }
  const wrongHash = { ...wrapped, scriptPubKey: hexToBytes('a914' + '00'.repeat(20) + '87') };
  expect(verifySpend(changed(push), 0, wrongHash,
    { witness: false }).ok).toBe(false);
});

it('switches script enforcement and rejects a reserved-value-only witness before activation', () => {
  let node = mine(nodeWith({ ...UPGRADE_PARAMS, coinbaseMaturity: 1 }));
  const spend = unsigned(node);
  const template = buildBlockTemplate(node, { payoutScript: aliceScript });
  expect(acceptBlock(node, mineBlock({ ...template, transactions: [spend] })).result.ok).toBe(true);
  const cbOnly = assembleBlock(template);
  const cb = cbOnly.transactions[0]!;
  const reserved = { ...cb, inputs: [{ ...cb.inputs[0]!, witness: [new Uint8Array(32)] }] };
  expect(acceptBlock(node, sealBlock({ ...cbOnly, transactions: [reserved] }, true, false)).result)
    .toMatchObject({ code: 'unexpected-witness' });
  node = upgradeNode(node, { ...SIM_PARAMS, coinbaseMaturity: 1 });
  expect(acceptBlock(node, mineBlock({ ...buildBlockTemplate(node, { payoutScript: aliceScript }),
    transactions: [spend] })).result).toMatchObject({ code: 'script-verify-failed' });
});

it('strips witness for old peers without changing block hash or txid, rejects raw witness bytes', () => {
  const genesis = makeGenesis(UPGRADE_PARAMS);
  const old = createNode(LEGACY_PARAMS, genesis);
  const modern = upgradeNode(createNode(UPGRADE_PARAMS, genesis), SIM_PARAMS);
  const raw = mineBlock(buildBlockTemplate(modern, { payoutScript: aliceScript }));
  expect(acceptBlock(old, raw).result).toMatchObject({ code: 'decode-failed' });
  const stripped = relayBytes(old, 'block', raw);
  expect(acceptBlock(old, stripped).result.ok).toBe(true);
  expect(parseBlock(stripped).header).toEqual(parseBlock(raw).header);
  expect(txid(parseBlock(stripped).transactions[0]!)).toBe(txid(parseBlock(raw).transactions[0]!));
  expect(segwitStateForChild(old, old.tipHash)).toBeNull();
  const template = buildBlockTemplate(old, { payoutScript: aliceScript, signal: true });
  expect(template).toMatchObject({ version: 0x20000000, witness: false });
});

it('applies preactivation and legacy mempool policy also when rebuilding', () => {
  const node = mine(nodeWith({ ...UPGRADE_PARAMS, coinbaseMaturity: 1 }));
  const tx = payment(node);
  expect(acceptTransaction(node, serializeTransaction(tx)).result).toMatchObject({ code: 'no-witness-yet' });
  const missing = { ...tx, inputs: [{ ...tx.inputs[0]!, prevTxid: new Uint8Array(32) }] };
  expect(acceptTransaction(node, serializeTransaction(missing)).result)
    .toMatchObject({ code: 'no-witness-yet' });
  const old = upgradeNode(node, { ...LEGACY_PARAMS, coinbaseMaturity: 1 });
  expect(acceptTransaction(old, serializeTransaction(tx)).result).toMatchObject({ code: 'decode-failed' });
  expect(acceptTransaction(old, relayBytes(old, 'tx', serializeTransaction(tx))).result)
    .toMatchObject({ code: 'bad-txns-nonstandard-inputs' });
  expect(rebuildMempool([unsigned(old)], tip(old).utxos, 1, old.params, new Set(), false).size).toBe(0);
  expect(relayBytes(node, 'tx', serializeTransaction(tx))).toEqual(serializeTransaction(tx));
  expect(serializeWithoutWitness(tx).length).toBeLessThan(serializeTransaction(tx).length);
});

function sizedBlock(node: NodeState, size: number): Uint8Array {
  const template = buildBlockTemplate(node, { payoutScript: aliceScript });
  const overhead = serializeBlockWithoutWitness(assembleBlock(template)).length;
  // An extra output needs 8 value bytes and a five-byte CompactSize at this length.
  const scriptPubKey = new Uint8Array(size - overhead - 13);
  scriptPubKey[0] = 0x6a;
  return mineBlock({ ...template, extraOutputs: [{ value: 0n, scriptPubKey }] });
}

it('accepts exactly one million stripped bytes and rejects one more before witness/coinbase checks', () => {
  const node = nodeWith(LEGACY_PARAMS);
  const exact = sizedBlock(node, 1000000);
  expect(exact.length).toBe(1000000);
  expect(acceptBlock(node, exact).result.ok).toBe(true);
  const over = sizedBlock(node, 1000001);
  expect(over.length).toBe(1000001);
  expect(acceptBlock(node, over).result).toMatchObject({ code: 'bad-blk-length' });
  const modern = nodeWith();
  const block = parseBlock(over);
  const invalid = { ...block, transactions: [{ ...block.transactions[0]!,
    inputs: [{ ...block.transactions[0]!.inputs[0]!, vout: 0 }] }] };
  expect(acceptBlock(modern, sealBlock(invalid, true, false)).result)
    .toMatchObject({ code: 'bad-blk-length' });
});

it('enforces the large first fork block and includes five-byte script lengths in template weight', () => {
  const node = nodeWith({ ...BIG_BLOCK_PARAMS, forkHeight: 1 });
  expect(acceptBlock(node, sizedBlock(node, 1000000)).result).toMatchObject({ code: 'fork-block-too-small' });
  const raw = sizedBlock(node, 1000001);
  expect(acceptBlock(node, raw).result.ok).toBe(true);
  expect(blockWeight(parseBlock(raw))).toBe(4000004);
  const scriptPubKey = new Uint8Array(1000001); scriptPubKey[0] = 0x6a;
  const template = buildBlockTemplate(node, { payoutScript: aliceScript,
    extraOutputs: [{ value: 0n, scriptPubKey }] });
  expect(blockWeight(assembleBlock(template))).toBeGreaterThan(4000004);
});
