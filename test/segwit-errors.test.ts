import { expect, it } from 'vitest';
import {
  bytesToHex, hexToBytes, concat, serializeTransaction, serializeWithoutWitness, parseTransaction,
  verifySpend, parseBlock, checkWitnessCommitment, hash256, witnessMerkleRoot,
  parseScript, encodePoint, publicKeyFromPrivate,
} from '../src/index.js';
import type { Transaction, TxInput, TxOutput } from '../src/index.js';
import { fixture, sample } from './segwit-fixtures.js';

function edit(tx: Transaction, index: number, change: Partial<TxInput>): Transaction {
  return { ...tx, inputs: tx.inputs.map((input, i) => i === index ? { ...input, ...change } : input) };
}

function rejects(tx: Transaction, index: number, prevout: TxOutput, reason: RegExp) {
  expect(verifySpend(tx, index, prevout)).toEqual({ ok: false, reason: expect.stringMatching(reason) });
}

it('rejects swapped, removed and malformed witness stacks', () => {
  const { tx, index, prevout } = sample('v0_p2wsh');
  const witness = tx.inputs[index]!.witness;
  rejects(edit(tx, index, { witness: tx.inputs[1]!.witness }), index, prevout,
    /Witness program hash mismatch/i);
  rejects(edit(tx, index, { witness: [] }), index, prevout, /Witness program was passed an empty witness/i);
  const reversed = [witness[0]!, witness[2]!, witness[1]!, witness[3]!];
  rejects(edit(tx, index, { witness: reversed }), index, prevout, /false.*empty top stack element/i);
  rejects(edit(tx, index, { witness: witness.slice(1) }), index, prevout, /current stack size/i);
  const dummy = [new Uint8Array([1]), ...witness.slice(1)];
  rejects(edit(tx, index, { witness: dummy }), index, prevout, /dummy/i);
  const script = witness.at(-1)!.slice(); script[5] = script[5]! ^ 1;
  rejects(edit(tx, index, { witness: [...witness.slice(0, -1), script] }), index, prevout,
    /Witness program hash mismatch/i);
  rejects(edit(tx, index, { scriptSig: hexToBytes('00') }), index, prevout, /scriptSig/i);
});

it('rejects wrong redeem scripts and noncanonical wrapped witness scriptSigs', () => {
  for (const type of ['p2sh-p2wpkh', 'p2sh-p2wsh', 'p2sh']) {
    const { tx, index, prevout } = sample(type);
    const script = tx.inputs[index]!.scriptSig.slice();
    script[script.length - 2] = script[script.length - 2]! ^ 1;
    rejects(edit(tx, index, { scriptSig: script }), index, prevout, /false.*empty top stack element/i);
    if (type === 'p2sh') continue;
    const original = tx.inputs[index]!.scriptSig;
    for (const scriptSig of [concat(hexToBytes('00'), original), concat(hexToBytes('4c'), original)]) {
      rejects(edit(tx, index, { scriptSig }), index, prevout, /only-redeemscript/i);
    }
  }
});

it('rejects legacy witnesses, wrong P2WPKH keys and missing signatures', () => {
  for (const type of ['p2pkh', 'p2sh']) {
    const { tx, index, prevout } = sample(type);
    rejects(edit(tx, index, { witness: [hexToBytes('01')] }), index, prevout,
      /Witness provided for non-witness script/i);
  }
  const { tx, index, prevout } = sample('v0_p2wpkh');
  const sig = tx.inputs[index]!.witness[0]!;
  rejects(edit(tx, index, { witness: [sig, encodePoint(publicKeyFromPrivate(1n), false)] }),
    index, prevout, /OP_EQUALVERIFY/i);
  rejects(edit(tx, index, { witness: [sig, encodePoint(publicKeyFromPrivate(1n))] }),
    index, prevout, /OP_EQUALVERIFY/i);
  rejects(edit(tx, index, { witness: [sig] }), index, prevout, /Witness program hash mismatch/i);
  rejects(edit(tx, index, { witness: [new Uint8Array(), tx.inputs[index]!.witness[1]!] }),
    index, prevout, /false.*empty top stack element/i);
  for (const i of [-1, 0.5, NaN, tx.inputs.length]) rejects(tx, i, prevout, /index/i);
});

it('rejects flags, empty witness records, truncation and noncanonical witness counts', () => {
  const { tx } = sample('v0_p2wpkh');
  const raw = serializeTransaction(tx);
  for (const flag of [0, 2, 3, 255]) {
    const bad = raw.slice(); bad[5] = flag;
    expect(() => parseTransaction(bad)).toThrow(/flag/i);
  }
  const stripped = serializeWithoutWitness(tx);
  const base = concat(stripped.slice(0, 4), hexToBytes('0001'), stripped.slice(4, -4));
  const empty = concat(base, new Uint8Array(tx.inputs.length), stripped.slice(-4));
  expect(() => parseTransaction(empty)).toThrow(/superfluous witness/i);
  const noncanonical = concat(base, hexToBytes('fd0000'), stripped.slice(-4));
  expect(() => parseTransaction(noncanonical)).toThrow(/canonical/i);
  for (let end = 0; end < raw.length; end++) expect(() => parseTransaction(raw.slice(0, end))).toThrow();
  const oneEmptyItem = edit(tx, 0, { witness: [new Uint8Array()] });
  expect(parseTransaction(serializeTransaction(oneEmptyItem)).tx).toEqual(oneEmptyItem);
});

// Reviewer fix: a bare RegExp inside toMatchObject is never compared with the reason string (checked:
// { reason: /reserved/i } passed against "Witness commitment mismatch"), so these checks only saw ok: false.
const fails = (reason: RegExp) => ({ ok: false, reason: expect.stringMatching(reason) });

it('checks missing, tampered, last and extended witness commitments', () => {
  const block = parseBlock(hexToBytes(fixture.blocks[1]!.rawHex));
  const coinbase = block.transactions[0]!;
  const commitment = coinbase.outputs.find(o => bytesToHex(o.scriptPubKey).startsWith('6a24aa21a9ed'))!;
  const change = (outputs: readonly TxOutput[]) => ({
    ...block, transactions: [{ ...coinbase, outputs }, ...block.transactions.slice(1)],
  });
  const bad = { ...commitment, scriptPubKey: concat(hexToBytes('6a24aa21a9ed'), new Uint8Array(32)) };
  expect(checkWitnessCommitment(change([bad]))).toEqual(fails(/mismatch/i));
  expect(checkWitnessCommitment(change([]))).toEqual(fails(/missing/i));
  expect(checkWitnessCommitment(change([bad, commitment]))).toEqual({ ok: true });
  expect(checkWitnessCommitment(change([commitment, bad]))).toEqual(fails(/mismatch/i));
  const extended = { ...commitment, scriptPubKey: concat(commitment.scriptPubKey, hexToBytes('ffff')) };
  expect(checkWitnessCommitment(change([extended]))).toEqual({ ok: true });
  for (const witness of [[], [new Uint8Array(31)], [new Uint8Array(32), new Uint8Array(32)]]) {
    const changed = { ...block,
      transactions: [edit(coinbase, 0, { witness }), ...block.transactions.slice(1)],
    };
    expect(checkWitnessCommitment(changed)).toEqual(fails(/reserved/i));
  }
  expect(checkWitnessCommitment({ ...block, transactions: [] })).toEqual(fails(/coinbase/i));
  const legacy = sample('p2pkh').tx;
  expect(checkWitnessCommitment({ ...block, transactions: [legacy] })).toEqual({ ok: true });
});

it('commits to a nonzero reserved value and to all non-coinbase witnesses', () => {
  const block = parseBlock(hexToBytes(fixture.blocks[1]!.rawHex));
  const reserved = new Uint8Array(32).fill(7);
  const computed = hash256(concat(witnessMerkleRoot(block), reserved));
  const coinbase = edit(block.transactions[0]!, 0, { witness: [reserved] });
  const outputs = [{ value: 0n, scriptPubKey: concat(hexToBytes('6a24aa21a9ed'), computed) }];
  const changed = { ...block, transactions: [{ ...coinbase, outputs }, ...block.transactions.slice(1)] };
  expect(checkWitnessCommitment(changed)).toEqual({ ok: true });
  const tx = block.transactions[1]!;
  const tampered = edit(tx, 0, { witness: [new Uint8Array([1])] });
  expect(checkWitnessCommitment({ ...changed,
    transactions: [changed.transactions[0]!, tampered, ...block.transactions.slice(2)],
  })).toEqual(fails(/mismatch/i));
});

it('enforces legacy multisig NULLDUMMY, count and order', () => {
  const { tx, index, prevout } = sample('p2sh');
  const ops = parseScript(tx.inputs[index]!.scriptSig);
  const push = (data: Uint8Array) => concat(new Uint8Array([data.length]), data);
  const values = ops.slice(1).map(op => { if (op.kind !== 'push') throw Error('fixture'); return op.data; });
  const [a, b, redeem] = values as [Uint8Array, Uint8Array, Uint8Array];
  rejects(edit(tx, index, { scriptSig: concat(hexToBytes('0101'), push(a), push(b), push(redeem)) }),
    index, prevout, /dummy/i);
  rejects(edit(tx, index, { scriptSig: concat(hexToBytes('00'), push(b), push(a), push(redeem)) }),
    index, prevout, /false.*empty top stack element/i);
  rejects(edit(tx, index, { scriptSig: concat(hexToBytes('00'), push(a), push(redeem)) }),
    index, prevout, /current stack size/i);
});
