import { expect, it } from 'vitest';
import {
  UPGRADE_PARAMS, LEGACY_PARAMS, SIM_PARAMS, NEVER_ACTIVE, ALWAYS_ACTIVE, createNode, makeGenesis,
  buildBlockTemplate, mineBlock, acceptBlock, acceptTransaction, tip, verifySpend, serializeTransaction,
  serializeWithoutWitness, serializeBlockWithoutWitness, parseBlock, parseTransaction, upgradeNode,
  segwitStateForChild, medianTimePast, relayBytes, concat, hexToBytes, checkRelay, UtxoSet,
  encodePoint, publicKeyFromPrivate, hash160, legacySighash, sign, encodeDER,
} from '../src/index.js';
import { aliceScript, bobScript, payment } from './sim-helpers.js';
import { sample } from './segwit-fixtures.js';

it('ignores all witness bytes when disabled, including future witness versions', () => {
  const { tx, index, prevout } = sample('v0_p2wpkh');
  const changed = { ...tx, inputs: tx.inputs.map((i, n) => n === index
    ? { ...i, witness: [new Uint8Array([0xff])] } : i) };
  expect(verifySpend(changed, index, prevout, { witness: false }).ok).toBe(true);
  expect(verifySpend(changed, index, prevout).ok).toBe(false);
  expect(verifySpend(changed, index,
    { ...prevout, scriptPubKey: hexToBytes('51020001') }, { witness: false }).ok).toBe(true);
});

it('keeps P2PKH and legacy P2SH multisig verification unchanged with witness disabled', () => {
  const key = encodePoint(publicKeyFromPrivate(7n));
  const push = (bytes: Uint8Array) => concat(new Uint8Array([bytes.length]), bytes);
  const pkh = concat(hexToBytes('76a914'), hash160(key), hexToBytes('88ac'));
  const multi = concat(hexToBytes('51'), push(key), hexToBytes('51ae'));
  const base = sample('v0_p2wpkh').tx;
  for (const script of [pkh, multi]) {
    const tx = { ...base, inputs: [{ ...base.inputs[0]!, witness: [], scriptSig: new Uint8Array() }] };
    const sig = concat(encodeDER(sign(legacySighash(tx, 0, script, 1), 7n)), new Uint8Array([1]));
    const scriptSig = script === pkh ? concat(push(sig), push(key))
      : concat(new Uint8Array([0]), push(sig), push(multi));
    const signed = { ...tx, inputs: [{ ...tx.inputs[0]!, scriptSig }] };
    const prevout = { value: 100n, scriptPubKey: script === pkh ? pkh
      : concat(hexToBytes('a914'), hash160(multi), hexToBytes('87')) };
    expect(verifySpend(signed, 0, prevout)).toEqual({ ok: true });
    expect(verifySpend(signed, 0, prevout, { witness: false })).toEqual({ ok: true });
    const bad = { ...signed, outputs: [{ value: 1n, scriptPubKey: bobScript }] };
    expect(verifySpend(bad, 0, prevout, { witness: false }).ok).toBe(false);
  }
});

it('uses the next block state for mempool admission at the actual activation boundary', () => {
  const params = { ...UPGRADE_PARAMS, coinbaseMaturity: 1,
    segwit: { ...UPGRADE_PARAMS.segwit, startTime: 0, period: 2, threshold: 2 } };
  let node = createNode(params, makeGenesis(params));
  for (let h = 1; h <= 4; h++) {
    node = acceptBlock(node, mineBlock(buildBlockTemplate(node, { payoutScript: aliceScript }))).node;
  }
  expect(tip(node).segwit).toBe('LOCKED_IN');
  const tx = payment(node);
  expect(acceptTransaction(node, serializeTransaction(tx)).result).toMatchObject({ code: 'no-witness-yet' });
  const stripped = parseTransaction(serializeWithoutWitness(tx)).tx;
  let template = buildBlockTemplate(node, { payoutScript: aliceScript });
  expect(acceptBlock(node, mineBlock({ ...template, transactions: [stripped] })).result.ok).toBe(true);
  node = acceptBlock(node, mineBlock(template)).node;
  expect(tip(node).height).toBe(5);
  expect(tip(node).segwit).toBe('LOCKED_IN');
  expect(acceptTransaction(node, serializeTransaction(tx)).result.ok).toBe(true);
  template = buildBlockTemplate(node, { payoutScript: aliceScript });
  expect(template.witness).toBe(true);
  expect(acceptBlock(node, mineBlock({ ...template, transactions: [stripped] })).result)
    .toMatchObject({ code: 'script-verify-failed' });
});

it('handles deployment sentinels, bad MTP inputs, and unknown deployment parents', () => {
  expect(() => medianTimePast([])).toThrow(/timestamp/);
  const never = { ...UPGRADE_PARAMS, segwit: { ...UPGRADE_PARAMS.segwit, startTime: NEVER_ACTIVE } };
  const node = createNode(never, makeGenesis(never));
  expect(tip(node).segwit).toBe('FAILED');
  expect(segwitStateForChild(node, node.tipHash)).toBe('FAILED');
  const always = { ...UPGRADE_PARAMS, segwit: { ...UPGRADE_PARAMS.segwit, startTime: ALWAYS_ACTIVE } };
  expect(tip(createNode(always, makeGenesis(always))).segwit).toBe('ACTIVE');
  const normal = createNode(UPGRADE_PARAMS, makeGenesis(UPGRADE_PARAMS));
  expect(() => segwitStateForChild(normal, 'ff'.repeat(32))).toThrow(/parent/);
  expect(() => createNode(LEGACY_PARAMS, makeGenesis(SIM_PARAMS))).toThrow(/decode/);
});

it('owns upgraded params and extra-output bytes, preserving earlier snapshots', () => {
  const node = createNode(UPGRADE_PARAMS, makeGenesis(UPGRADE_PARAMS));
  const params = { ...UPGRADE_PARAMS, segwit: { ...UPGRADE_PARAMS.segwit } };
  const changed = upgradeNode(node, params);
  params.segwit.threshold = 1;
  expect(changed.params.segwit.threshold).toBe(12);
  expect(changed.blocks).toBe(node.blocks);
  expect(changed.mempool).toBe(node.mempool);
  const scriptPubKey = hexToBytes('6a0101');
  const template = buildBlockTemplate(node, { payoutScript: aliceScript,
    extraOutputs: [{ value: 0n, scriptPubKey }] });
  scriptPubKey.fill(0);
  template.extraOutputs![0]!.scriptPubKey.fill(0);
  expect(template.extraOutputs![0]!.scriptPubKey).toEqual(hexToBytes('6a0101'));
  expect(acceptBlock(node, mineBlock(template)).result.ok).toBe(true);
});

it('rejects trailing relay bytes and unknown legacy input coins, and round-trips stripped blocks', () => {
  const old = createNode(LEGACY_PARAMS, makeGenesis(UPGRADE_PARAMS));
  const { tx } = sample('v0_p2wpkh');
  expect(() => relayBytes(old, 'tx', concat(serializeTransaction(tx), new Uint8Array([0]))))
    .toThrow(/Trailing/);
  expect(checkRelay(tx, new Map(), new UtxoSet(), 1, LEGACY_PARAMS, false))
    .toMatchObject({ code: 'bad-txns-inputs-missingorspent' });
  const raw = makeGenesis(UPGRADE_PARAMS);
  expect(serializeBlockWithoutWitness(parseBlock(raw))).toEqual(raw);
});
