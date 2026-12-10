import { createHash, createHmac } from 'node:crypto';
import { expect, it } from 'vitest';
import { pureSha256, pureRipemd160, pureHmacSha256, bytesToHex } from '../src/index.js';
import { createHash as browserHash, createHmac as browserHmac } from '../playground/node-crypto-browser.js';
const text = (value: string) => new TextEncoder().encode(value);

it.each([
  ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
  ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
  [
    'abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq',
    '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1'
  ],
  ['a'.repeat(1_000_000), 'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0']
])('SHA-256 published vector %#', (message, expected) => {
  expect(bytesToHex(pureSha256(text(message)))).toBe(expected);
});

it.each([
  ['', '9c1185a5c5e9fc54612808977ee8f548b2258d31'],
  ['a', '0bdc9d2d256b3ee9daae347be6f4dc835a467ffe'],
  ['abc', '8eb208f7e05d987a9b044a8e98c6b087f15a0bfc'],
  ['message digest', '5d0689ef49d2fae572b881b123a85ffa21595f36'],
  ['abcdefghijklmnopqrstuvwxyz', 'f71c27109c692c1b56bbdceb5b9d2865b3708dbc'],
  [
    'abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq',
    '12a053384a9c0c88e405a06c27dcf49ada62eb2b'
  ],
  [
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789',
    'b0e20b6e3116640286ed3a87a5713079b21f5189'
  ],
  ['1234567890'.repeat(8), '9b752e45573d4b39f4dbd3323cab82bf63326bfb'],
  ['a'.repeat(1_000_000), '52783243c1697bdbe16d37f97f68f08325dc1528']
])('RIPEMD-160 paper vector %#', (message, expected) => {
  expect(bytesToHex(pureRipemd160(text(message)))).toBe(expected);
});

it.each([
  [
    new Uint8Array(20).fill(0x0b),
    text('Hi There'),
    'b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7',
  ],
  [
    text('Jefe'),
    text('what do ya want for nothing?'),
    '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
  ],
  [
    new Uint8Array(20).fill(0xaa),
    new Uint8Array(50).fill(0xdd),
    '773ea91e36800e46854db8ebd09181a72959098b3ef8c122d9635514ced565fe',
  ],
  [
    Uint8Array.from({ length: 25 }, (_, i) => i + 1),
    new Uint8Array(50).fill(0xcd),
    '82558a389a443c0ea4cc819899f2083a85f0faa3e578f8077a2e3ff46729665b',
  ],
  [
    new Uint8Array(131).fill(0xaa),
    text('Test Using Larger Than Block-Size Key - Hash Key First'),
    '60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54',
  ],
  [
    new Uint8Array(131).fill(0xaa),
    text(
      'This is a test using a larger than block-size key and a larger than block-size data. ' +
        'The key needs to be hashed before being used by the HMAC algorithm.',
    ),
    '9b09ffa71b942fcb27635fbcd5b0e944bfdc63644f0713938a7f51535c3a35e2',
  ],
] as const)('HMAC RFC 4231 vector %#', (key, message, expected) => {
  expect(bytesToHex(pureHmacSha256(key, message))).toBe(expected);
});

let seed = 0x12345678;

function random(): number {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed;
}

const lengths = [...Array.from({
  length: 301
}, (_, i) => i), ...Array.from({
  length: 200
}, () => random() % 5001)];

it.each(lengths)('matches Node and randomly chunked updates at %i bytes', length => {
  const bytes = Uint8Array.from({
    length
  }, () => random() >>> 24);

  const key = Uint8Array.from({
    length: random() % 160
  }, () => random() >>> 24);

  for (const [algorithm, pure] of [['sha256', pureSha256], ['ripemd160', pureRipemd160]] as const) {
    const expected = createHash(algorithm).update(bytes).digest('hex');
    expect(bytesToHex(pure(bytes))).toBe(expected);
    const stream = browserHash(algorithm);

    for (let i = 0; i < length; ) {
      const end = i + 1 + random() % 79;
      stream.update(bytes.slice(i, end));
      i = end;
    }

    expect(bytesToHex(stream.digest())).toBe(expected);
  }

  const expected = createHmac('sha256', key).update(bytes).digest('hex');
  expect(bytesToHex(pureHmacSha256(key, bytes))).toBe(expected);
  const stream = browserHmac('sha256', key);

  for (let i = 0; i < length; ) {
    const end = i + 1 + random() % 97;
    stream.update(bytes.slice(i, end));
    i = end;
  }

  expect(bytesToHex(stream.digest())).toBe(expected);
});

it('rejects unsupported algorithms and finalized streams; copies update bytes and HMAC keys', () => {
  expect(() => browserHash('sha512')).toThrow(/Unsupported/);
  expect(() => browserHmac('ripemd160', text('key'))).toThrow(/Unsupported/);
  const bytes = text('abc');
  const hash = browserHash('sha256').update(bytes);
  bytes.fill(0);
  expect(bytesToHex(hash.digest())).toBe(bytesToHex(pureSha256(text('abc'))));
  expect(() => hash.digest()).toThrow(/digest/);
  expect(() => hash.update(bytes)).toThrow(/digest/);
  const key = text('key');
  const hmac = browserHmac('sha256', key);
  key.fill(0);
  expect(bytesToHex(hmac.digest())).toBe(bytesToHex(pureHmacSha256(text('key'), new Uint8Array())));
});
