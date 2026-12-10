import { opcodeName } from '../playground/lib/opcodes.js';
import { expect, it } from 'vitest';
import { blocks, spends } from './fixtures.js';

import {
  hexToBytes,
  parseBlock,
  serializeTransaction,
  hash256,
  merkleRoot,
  bytesToHex,
  blockHash,
  bytesToBigInt,
  parseTransaction,
  encodePoint,
  publicKeyFromPrivate,
  isP2PKH,
  isP2PK,
} from '../src/index.js';

import { annotateTransaction, annotateHeader } from '../playground/lib/annotate.js';
import type { Segment } from '../playground/lib/annotate.js';
import { merkleLevels } from '../playground/lib/merkle-levels.js';
import { mineBatch } from '../playground/lib/mining.js';
import { btc, parseBtc, displayHex, leadingZeroBits, duration, plural } from '../playground/lib/format.js';

function coverage(segments: readonly Segment[], bytes: Uint8Array): void {
  let next = 0;

  for (const segment of segments) {
    expect(segment.start).toBe(next);
    expect(segment.end).toBeGreaterThanOrEqual(next);
    next = segment.end;
  }

  expect(next).toBe(bytes.length);
}

it('annotates every byte of all fixture transactions and headers', () => {
  for (const fixture of blocks) {
    const block = parseBlock(hexToBytes(fixture.rawHex));
    coverage(
      annotateHeader(hexToBytes(fixture.rawHex).slice(0, 80)),
      hexToBytes(fixture.rawHex).slice(0, 80),
    );

    for (const tx of block.transactions) {
      const bytes = serializeTransaction(tx);
      coverage(annotateTransaction(bytes), bytes);
    }
  }

  for (const spend of spends) for (const raw of [spend.rawHex, ...spend.inputs.map(i => i.prevRawHex)]) {
    coverage(annotateTransaction(hexToBytes(raw)), hexToBytes(raw));
  }
});

it('decodes known amounts, outpoints, script pushes and header fields', () => {
  const segments = annotateTransaction(hexToBytes(spends[0]!.rawHex));

  expect(segments.map(s => s.field)).toEqual([
    'version',
    'input-count',
    'previous-txid',
    'vout',
    'script-length',
    'scriptSig',
    'sequence',
    'output-count',
    'value',
    'script-length',
    'scriptPubKey',
    'value',
    'script-length',
    'scriptPubKey',
    'locktime'
  ]);

  expect(segments.find(s => s.field === 'value')!.detail).toBe('10.00000000 BTC');
  expect(segments.find(s => s.field === 'vout')!.detail).toBe('spends output 0');
  expect(segments.find(s => s.field === 'scriptSig')!.detail).toMatch(
    /push \d+ bytes: DER signature \+ hash type 0x01/,
  );
  const pkh = annotateTransaction(hexToBytes(spends[1]!.rawHex));
  expect(pkh.find(s => s.field === 'scriptSig')!.detail).toContain('push 65 bytes: uncompressed public key');
  const header = annotateHeader(hexToBytes(blocks[0]!.rawHex).slice(0, 80));
  expect(header.map(s => s.field)).toEqual([
    'version', 'previous-block', 'merkle-root', 'timestamp', 'bits', 'nonce',
  ]);
  expect(header[3]!.detail).toBe('2009-01-03T18:15:05.000Z');
  expect(header[4]!.detail).toBe('0x1d00ffff');
  expect(() => annotateHeader(new Uint8Array(81))).toThrow();
  expect(() => annotateTransaction(new Uint8Array([1]))).toThrow();
  expect(() => annotateTransaction(new Uint8Array([...hexToBytes(spends[0]!.rawHex), 0]))).toThrow();
});

it('merkle roots match every fixture and never mutate or expose input bytes', () => {
  for (const fixture of blocks) {
    const block = parseBlock(hexToBytes(fixture.rawHex));
    const leaves = block.transactions.map(tx => hash256(serializeTransaction(tx)));
    const levels = merkleLevels(leaves);
    expect(levels.at(-1)![0]!.hash).toEqual(merkleRoot(leaves));
    expect(levels.at(-1)![0]!.hash).toEqual(block.header.merkleRoot);
    expect(bytesToHex(levels.at(-1)![0]!.hash.slice().reverse())).toBe(fixture.merkleRoot);
    const old = levels[0]![0]!.hash;
    leaves[0]!.fill(0);
    old.fill(0);
    expect(levels[0]![0]!.hash).not.toEqual(old);
  }
});

it('annotates both compressed key parities, generic pushes, and a nonzero locktime', () => {
  const tx = parseTransaction(hexToBytes(spends[0]!.rawHex)).tx;

  for (const key of [1n, 6n]) {
    const publicKey = encodePoint(publicKeyFromPrivate(key));
    const scriptSig = new Uint8Array([33, ...publicKey, 1, 0xff]);

    const edited = {
      ...tx,
      locktime: 123,

      inputs: [{
        ...tx.inputs[0]!,
        scriptSig
      }]
    };

    const segments = annotateTransaction(serializeTransaction(edited));
    expect(segments.find(segment => segment.field === 'scriptSig')!.detail).toBe(
      'push 33 bytes: compressed public key; push 1 byte: ff',
    );
    expect(segments.at(-1)!.detail).toBe('123');
    expect(Object.isFrozen(segments)).toBe(true);
    expect(Object.isFrozen(segments[0])).toBe(true);
  }

  const scriptSig = new Uint8Array([33, ...new Uint8Array(33).fill(0xff)]);

  const segments = annotateTransaction(serializeTransaction({
    ...tx,

    inputs: [{
      ...tx.inputs[0]!,
      scriptSig
    }]
  }));

  expect(segments.find(segment => segment.field === 'scriptSig')!.detail).toBe(
    `push 33 bytes: ${'ff'.repeat(33)}`,
  );
});

it.each([
  [3, [1, 0, 0]],
  [9, [1, 1, 1, 0, 0]],
] as const)('flags copied nodes for %i leaves', (count, flags) => {
  const levels = merkleLevels(Array.from({
    length: count
  }, (_, i) => hash256(new Uint8Array([i]))));

  expect(levels.map(level => level.filter(n => n.duplicate).length)).toEqual(flags);

  for (const level of levels) if (level.at(-1)!.duplicate)
    expect(level.at(-1)!.hash).toEqual(level.at(-2)!.hash);
});

it('rejects malformed merkle leaves', () => {
  expect(() => merkleLevels([])).toThrow();
  expect(() => merkleLevels([new Uint8Array(31)])).toThrow();
});

it('mines in resumable batches, including nonce zero and exhaustion', () => {
  const header = parseBlock(hexToBytes(blocks[0]!.rawHex)).header;
  const target = (1n << 248n) - 1n;
  const found = mineBatch(header, 0, 10000, target);
  expect(found.found).not.toBeNull();

  expect(BigInt('0x' + blockHash({
    ...header,
    nonce: found.found!
  }))).toBeLessThanOrEqual(target);

  expect(found.next).toBe(found.found! + 1);
  expect(bytesToBigInt(found.lastHash!.slice().reverse())).toBeLessThanOrEqual(target);
  expect(mineBatch(header, 0, 1, (1n << 256n) - 1n).found).toBe(0);

  expect(mineBatch(header, 0, 0, target)).toEqual({
    found: null,
    next: 0,
    lastHash: null
  });

  const miss = mineBatch(header, 0xffffffff, 10, 0n);
  expect(miss.next).toBe(0x100000000);
  expect(miss.found).toBeNull();

  expect(bytesToHex(miss.lastHash!.slice().reverse())).toBe(blockHash({
    ...header,
    nonce: 0xffffffff
  }));

  expect(mineBatch(header, 0x100000000, 1, target).lastHash).toBeNull();

  for (const args of [
    [-1, 1, target], [0, -1, target], [0, 1, -1n], [0, 1, 1n << 256n], [0.5, 1, target],
  ] as const) {
    expect(() => mineBatch(header, args[0], args[1], args[2])).toThrow();
  }
});

it('formats and parses exact satoshis, hex, zero bits and durations', () => {
  expect(btc(1n)).toBe('0.00000001 BTC');
  expect(btc(-100000001n)).toBe('-1.00000001 BTC');
  expect(parseBtc('10.00000001')).toBe(1000000001n);
  expect(parseBtc('0')).toBe(0n);

  // Short fractions mean tenths, not satoshis: '10.5' is 10.5 BTC (added by the playground reviewer).
  expect(parseBtc('10.5')).toBe(1050000000n);

  expect(parseBtc('0.1')).toBe(10000000n);

  for (const value of ['-1', '1e3', '0.000000001', '', '184467440738'])
    expect(() => parseBtc(value)).toThrow();

  expect(displayHex(new Uint8Array([0, 255]))).toBe('00ff');
  expect(displayHex(new Uint8Array([0, 255]), true)).toBe('ff00');
  expect(leadingZeroBits(0n)).toBe(256);
  expect(leadingZeroBits(1n << 247n)).toBe(8);
  expect(() => leadingZeroBits(-1n)).toThrow();
  expect(() => leadingZeroBits(1n << 256n)).toThrow();
  expect(duration(1)).toBe('1.0 second');
  expect(duration(60)).toBe('1.0 minute');
  expect(duration(3600)).toBe('1.0 hour');
  expect(duration(86400)).toBe('1.0 day');
  expect(duration(31557600)).toBe('1.0 year');
  expect(duration(Infinity)).toBe('not available');
  expect(duration(-1)).toBe('not available');
});

const namedOpcodes = [
  [0x00, 'OP_0'],
  [0x4c, 'OP_PUSHDATA1'],
  [0x4d, 'OP_PUSHDATA2'],
  [0x4e, 'OP_PUSHDATA4'],
  [0x4f, 'OP_1NEGATE'],
  [0x51, 'OP_1'],
  [0x52, 'OP_2'],
  [0x53, 'OP_3'],
  [0x54, 'OP_4'],
  [0x55, 'OP_5'],
  [0x56, 'OP_6'],
  [0x57, 'OP_7'],
  [0x58, 'OP_8'],
  [0x59, 'OP_9'],
  [0x5a, 'OP_10'],
  [0x5b, 'OP_11'],
  [0x5c, 'OP_12'],
  [0x5d, 'OP_13'],
  [0x5e, 'OP_14'],
  [0x5f, 'OP_15'],
  [0x60, 'OP_16'],
  [0x61, 'OP_NOP'],
  [0x69, 'OP_VERIFY'],
  [0x6a, 'OP_RETURN'],
  [0x76, 'OP_DUP'],
  [0x87, 'OP_EQUAL'],
  [0x88, 'OP_EQUALVERIFY'],
  [0xa6, 'OP_RIPEMD160'],
  [0xa8, 'OP_SHA256'],
  [0xa9, 'OP_HASH160'],
  [0xaa, 'OP_HASH256'],
  [0xab, 'OP_CODESEPARATOR'],
  [0xac, 'OP_CHECKSIG'],
  [0xad, 'OP_CHECKSIGVERIFY'],
  [0xae, 'OP_CHECKMULTISIG'],
  [0xaf, 'OP_CHECKMULTISIGVERIFY'],
  [0x01, 'OP_UNKNOWN(0x01)'],
  [0x50, 'OP_UNKNOWN(0x50)'],
  [0xff, 'OP_UNKNOWN(0xff)']
] as const;

it.each(namedOpcodes)('names script opcode %i as %s', (opcode, name) => {
  expect(opcodeName(opcode)).toBe(name);
});

it.each([
  [0, 'transaction', undefined, 'transactions'],
  [1, 'transaction', undefined, 'transaction'],
  [2, 'transaction', undefined, 'transactions'],
  [1, 'byte', undefined, 'byte'],
  [2, 'byte', undefined, 'bytes'],
  [1, 'try', 'tries', 'try'],
  [2, 'try', 'tries', 'tries']
])('pluralizes %i %s', (count, singular, pluralForm, expected) => {
  expect(plural(count, singular, pluralForm)).toBe(expected);
});

it('names P2PK and P2PKH templates and their pushes in real fixture outputs', () => {
  const seen = new Set<string>();

  for (const spend of spends) {
    for (const raw of [spend.rawHex, ...spend.inputs.map(input => input.prevRawHex)]) {
      const tx = parseTransaction(hexToBytes(raw)).tx;
      const details = annotateTransaction(hexToBytes(raw))
        .filter(segment => segment.field === 'scriptPubKey');

      tx.outputs.forEach((output, index) => {
        const script = output.scriptPubKey;

        if (isP2PKH(script)) {
          seen.add('P2PKH');
          const hash = bytesToHex(script.slice(3, 23));

          // Address suffixes are checked separately; preserve the exact opcode/push description here.
          expect(details[index]!.detail.split(' · ')[0]).toBe(
            'P2PKH (pay to public key hash): OP_DUP OP_HASH160 ' +
              'push 20 bytes: ' + hash + ' (public key hash) OP_EQUALVERIFY OP_CHECKSIG'
          );
        } else if (isP2PK(script)) {
          seen.add('P2PK');
          const key = script.slice(1, -1);

          expect(details[index]!.detail.split(' · ')[0]).toBe(
            'P2PK (pay to public key): push ' + key.length + ' bytes: ' +
              bytesToHex(key) + ' (public key) OP_CHECKSIG'
          );
        }
      });
    }
  }

  expect([...seen].sort()).toEqual(['P2PK', 'P2PKH']);
});
