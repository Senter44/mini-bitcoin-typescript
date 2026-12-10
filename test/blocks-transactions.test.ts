import { expect, it } from 'vitest';
import { blocks } from './fixtures.js';
import { hexToBytes, bytesToHex, hash256, parseBlock, parseHeader, blockHash,
  merkleRoot, bitsToTarget, checkProofOfWork, parseTransaction,
  serializeTransaction, serializeHeader, txid, concat, writeU32LE, bytesToBigInt } from '../src/index.js';

it.each(blocks)('parses and validates mainnet block $height', (fixture) => {
  const raw = hexToBytes(fixture.rawHex);
  const block = parseBlock(raw);
  expect(blockHash(block.header)).toBe(fixture.hash);
  expect(block.header.bits).toBe(fixture.bits);
  expect(block.header.nonce).toBe(fixture.nonce);
  expect(block.transactions).toHaveLength(fixture.txCount);
  expect(block.transactions.map(txid)).toEqual(fixture.txids);
  const root = merkleRoot(block.transactions.map((tx) => hash256(serializeTransaction(tx))));
  expect(root).toEqual(block.header.merkleRoot);
  expect(bytesToHex(root.slice().reverse())).toBe(fixture.merkleRoot);
  expect(checkProofOfWork(block.header)).toBe(true);
  let offset = 81; // These fixtures each have fewer than 253 transactions.
  for (const tx of block.transactions) {
    const parsed = parseTransaction(raw, offset);
    expect(serializeTransaction(tx)).toEqual(raw.slice(offset, parsed.next));
    expect(txid(parsed.tx)).toBe(txid(tx));
    offset = parsed.next;
  }
  expect(offset).toBe(raw.length);
});

it('pins the genesis hash, txid and single-leaf merkle root', () => {
  const block = parseBlock(hexToBytes(blocks[0]!.rawHex));
  expect(blockHash(block.header)).toBe('000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f');
  expect(txid(block.transactions[0]!)).toBe('4a5e1e4baab89f3a32518a88c31bc87f618f76673e2cc77ab2127b7afdeda33b');
  expect(bitsToTarget(0x1d00ffff)).toBe(0xffffn * 256n ** 26n);
  expect(checkProofOfWork({ ...block.header, nonce: block.header.nonce + 1 })).toBe(false);
});

it('rejects truncated blocks, transactions and trailing bytes, and accepts SegWit', () => {
  const raw = hexToBytes(blocks[0]!.rawHex);
  expect(() => parseHeader(raw.slice(0, 79))).toThrow(/truncat/i);
  expect(() => parseBlock(raw.slice(0, -1))).toThrow(/truncat/i);
  expect(() => parseBlock(concat(raw, new Uint8Array([0])))).toThrow(/trailing/i);
  const original = parseBlock(raw).transactions[0]!;
  const segwit = { ...original, inputs: [{ ...original.inputs[0]!, witness: [new Uint8Array(32)] }] };
  expect(parseTransaction(serializeTransaction(segwit)).tx).toEqual(segwit);
  const tx = serializeTransaction(parseBlock(raw).transactions[0]!);
  for (let end = 0; end < tx.length; end++) {
    expect(() => parseTransaction(tx.slice(0, end))).toThrow();
  }
});

it('preserves signed version bits and offsets without mutating bytes', () => {
  const tx = parseBlock(hexToBytes(blocks[0]!.rawHex)).transactions[0]!;
  const changed = { ...tx, version: -1 };
  const raw = serializeTransaction(changed);
  expect(raw.slice(0, 4)).toEqual(writeU32LE(0xffffffff));
  expect(parseTransaction(concat(new Uint8Array([7]), raw), 1)).toEqual({ tx: changed, next: raw.length + 1 });
});

it('owns its parsed bytes and freezes transaction structure', () => {
  const raw = hexToBytes(blocks[0]!.rawHex);
  const block = parseBlock(raw);
  const tx = block.transactions[0]!;
  const original = serializeTransaction(tx);
  raw.fill(0);
  tx.inputs[0]!.prevTxid.fill(9);
  tx.inputs[0]!.scriptSig.fill(9);
  tx.outputs[0]!.scriptPubKey.fill(9);
  block.header.merkleRoot.fill(9);
  expect(serializeTransaction(tx)).toEqual(original);
  expect(blockHash(block.header)).toBe(blocks[0]!.hash);
  expect(Object.isFrozen(tx)).toBe(true);
  expect(Object.isFrozen(tx.inputs)).toBe(true);
  expect(Object.isFrozen(tx.outputs[0])).toBe(true);
});

it('checks compact target signs, overflow, zero and the mainnet limit', () => {
  expect(bitsToTarget(0x02123456)).toBe(0x1234n);
  expect(bitsToTarget(0x01123456)).toBe(0x12n);
  expect(bitsToTarget(0x00800001)).toBe(0n);
  expect(bitsToTarget(0x220000ff)).toBe(0xffn << 248n);
  expect(bitsToTarget(0x2100ffff)).toBe(0xffffn << 240n);
  for (const bits of [0x1d80ffff, 0x23000001, 0x22000100, 0x21010000, -1, 2 ** 32, 1.5]) {
    expect(() => bitsToTarget(bits)).toThrow();
  }
  const header = parseBlock(hexToBytes(blocks[0]!.rawHex)).header;
  for (const bits of [0, 0x1d80ffff, 0x23000001, 0x1d010000]) {
    expect(checkProofOfWork({ ...header, bits })).toBe(false);
  }
  // Changing bits changes the header hash, so the cases above fail on the hash alone.
  // Here the target is so easy the new hash meets it: only the mainnet limit can reject it.
  // (Added by the batch-2 reviewer after a mutation test showed the limit was untested.)
  const easy = { ...header, bits: 0x2100ffff };
  expect(bytesToBigInt(hash256(serializeHeader(easy)).reverse()) <= bitsToTarget(easy.bits)).toBe(true);
  expect(checkProofOfWork(easy)).toBe(false);
});

it('duplicates odd merkle leaves at each level and rejects invalid leaves', () => {
  const leaves = [1, 2, 3].map((n) => new Uint8Array(32).fill(n));
  const expected = hash256(concat(hash256(concat(leaves[0]!, leaves[1]!)), hash256(concat(leaves[2]!, leaves[2]!))));
  expect(merkleRoot(leaves)).toEqual(expected);
  expect(() => merkleRoot([])).toThrow();
  expect(() => merkleRoot([new Uint8Array(31)])).toThrow();
});

it('rejects invalid serializer fields rather than truncating them', () => {
  const block = parseBlock(hexToBytes(blocks[0]!.rawHex));
  const tx = block.transactions[0]!;
  for (const version of [-0x80000001, 0x80000000, 0.5]) {
    expect(() => serializeTransaction({ ...tx, version })).toThrow(/int32/);
    expect(() => serializeHeader({ ...block.header, version })).toThrow(/int32/);
  }
  expect(() => serializeHeader({ ...block.header, merkleRoot: new Uint8Array(31) })).toThrow(/32 bytes/);
  expect(() => serializeHeader({ ...block.header, previousBlockHash: new Uint8Array(33) })).toThrow(/32 bytes/);
  expect(() => serializeTransaction({ ...tx, inputs: [{ ...tx.inputs[0]!, prevTxid: new Uint8Array(31) }] })).toThrow(/32 bytes/);
  expect(() => serializeTransaction({ ...tx, outputs: [{ ...tx.outputs[0]!, value: -1n }] })).toThrow(/range/);
});

it('round-trips multi-byte script lengths and bigint amounts without precision loss', () => {
  const tx = parseBlock(hexToBytes(blocks[0]!.rawHex)).transactions[0]!;
  const changed = { ...tx, inputs: [{ ...tx.inputs[0]!, scriptSig: new Uint8Array(253).fill(42) }],
    outputs: [{ value: 0xffffffffffffffffn, scriptPubKey: new Uint8Array(65536).fill(7) }] };
  const raw = serializeTransaction(changed);
  expect(parseTransaction(raw)).toEqual({ tx: changed, next: raw.length });
});
