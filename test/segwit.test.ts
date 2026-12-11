import { expect, it } from 'vitest';
import {
  bytesToHex, hexToBytes, concat, writeU32LE, readCompactSize, readU32LE, readU64LE,
  segwitSighash, serializeTransaction, serializeWithoutWitness, txid, wtxid, weight, vsize,
  parseTransaction, parseBlock, blockHash, hash256, merkleRoot, blockWeight,
  checkWitnessCommitment, verifyInput, verifySpend,
} from '../src/index.js';
import { fixture, parse, sample } from './segwit-fixtures.js';

for (const example of fixture.bip143) {
  it(`round-trips BIP 143 ${example.section}`, () => {
    expect(bytesToHex(serializeTransaction(parse(example.signedTx)))).toBe(example.signedTx);
  });
  for (const [n, vector] of example.cases.entries()) {
    it(`hashes BIP 143 ${example.section} case ${n}`, () => {
      const tx = parse(example.unsignedTx);
      const index = tx.inputs.findIndex(i => {
        return bytesToHex(concat(i.prevTxid, writeU32LE(i.vout))) === vector.outpoint;
      });
      const script = hexToBytes(vector.scriptCodeWithLength);
      const digest = segwitSighash(tx, index, script.slice(readCompactSize(script).next),
        readU64LE(hexToBytes(vector.amountLE)).value, readU32LE(hexToBytes(vector.hashTypeLE)).value);
      expect(bytesToHex(digest)).toBe(vector.sigHash);
    });
  }
}

it.each(fixture.blocks)('checks every byte, hash and weight in block $height', f => {
  const raw = hexToBytes(f.rawHex);
  const block = parseBlock(raw);
  expect(blockHash(block.header)).toBe(f.hash);
  expect(raw.length).toBe(f.size);
  expect(blockWeight(block)).toBe(f.weight);
  expect(checkWitnessCommitment(block)).toEqual({ ok: true });
  const root = merkleRoot(block.transactions.map(tx => hash256(serializeWithoutWitness(tx))));
  expect(root).toEqual(block.header.merkleRoot);
  expect(bytesToHex(root.slice().reverse())).toBe(f.merkleRoot);
  let offset = readCompactSize(raw, 80).next;
  for (const [i, tx] of block.transactions.entries()) {
    const end = parseTransaction(raw, offset).next;
    expect(serializeTransaction(tx)).toEqual(raw.slice(offset, end));
    expect(txid(tx)).toBe(f.txs[i]!.txid);
    expect(end - offset).toBe(f.txs[i]!.size);
    expect(weight(tx)).toBe(f.txs[i]!.weight);
    expect(vsize(tx)).toBe(Math.ceil(f.txs[i]!.weight / 4));
    offset = end;
  }
  expect(offset).toBe(raw.length);
});

for (const spend of fixture.spends) {
  for (const input of spend.inputs) {
    it(`verifies ${spend.txid.slice(0, 8)} input ${input.index} ${input.prevType}`, () => {
      const tx = parse(spend.rawHex);
      const prev = parse(fixture.prevTxs[input.prevTxid]!);
      const prevout = prev.outputs[input.prevVout]!;
      expect(prevout.value).toBe(BigInt(input.value));
      expect(verifyInput(tx, input.index, prev)).toEqual({ ok: true });
      const changed = verifySpend(tx, input.index, { ...prevout, value: prevout.value + 1n });
      // BIP 143 commits to the spent amount; legacy signatures intentionally do not.
      expect(changed.ok).toBe(input.prevType === 'p2pkh' || input.prevType === 'p2sh');
      if (!changed.ok) expect(changed.reason)
        .toBe('Script evaluated without error but finished with a false/empty top stack element');
    });
  }
}

it('separates witness malleability from the txid and owns parsed witness bytes', () => {
  const { tx, prev, index } = sample('v0_p2wpkh');
  const raw = serializeTransaction(tx);
  const owned = parseTransaction(raw).tx;
  const witness = tx.inputs[index]!.witness.map(item => item.slice());
  witness[0]![10] = witness[0]![10]! ^ 1;
  const changed = { ...tx, inputs: tx.inputs.map((i, n) => n === index ? { ...i, witness } : i) };
  expect(txid(changed)).toBe(txid(tx));
  expect(wtxid(changed)).not.toBe(wtxid(tx));
  expect(verifyInput(changed, index, prev).ok).toBe(false);
  raw.fill(0);
  owned.inputs[index]!.witness[0]!.fill(0);
  expect(serializeTransaction(owned)).toEqual(serializeTransaction(tx));
  expect(Object.isFrozen(owned.inputs[index]!.witness)).toBe(true);
  const legacy = sample('p2pkh').tx;
  expect(wtxid(legacy)).toBe(txid(legacy));
});
