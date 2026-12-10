import { expect, it } from 'vitest';
import {
  N, G, NETWORKS, encodePoint, bigIntToBytes, bytesToBigInt, hexToBytes, hash160, sha256,
  encodeWif, decodeWif, p2pkhAddress, p2wpkhAddress, p2shAddress, p2wshAddress,
  encodeAddress, decodeAddress, addressToScriptPubKey, scriptPubKeyToAddress,
  base58CheckEncode, bech32Encode, convertBits,
} from '../src/index.js';
import type { Address } from '../src/index.js';
import { sample } from './helpers.js';
import { networks } from './address-fixtures.js';

it('matches every independently checked private-key-1 string', () => {
  expect(p2pkhAddress(encodePoint(G), 'mainnet')).toBe('1BgGZ9tcN4rm9KBzDn7KprQz87SZ26SAMH');
  expect(p2pkhAddress(encodePoint(G, false), 'mainnet')).toBe('1EHNa6Q4Jz2uvNExL497mE43ikXhwF6kZm');
  expect(encodeWif(1n, { compressed: true, network: 'mainnet' }))
    .toBe('KwDiBf89QgGbjEhKnhXJuH7LrciVrZi3qYjgd9M7rFU73sVHnoWn');
  expect(encodeWif(1n, { compressed: false, network: 'mainnet' }))
    .toBe('5HpHagT65TZzG1PH3CSu63k8DbpvD8s5ip4nEB3kEsreAnchuDf');
  expect(p2wpkhAddress(encodePoint(G), 'mainnet')).toBe('bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4');
});

const keys = [1n, N - 1n, ...Array.from({ length: 50 }, (_, i) =>
  bytesToBigInt(sample(`wif-${i}`)) % (N - 1n) + 1n)];
for (const network of networks) for (const compressed of [false, true]) {
  it(`round-trips WIF boundary keys and 50 seeded keys: ${network}, ${compressed}`, () => {
    for (const privateKey of keys) {
      expect(decodeWif(encodeWif(privateKey, { compressed, network }), network))
        .toEqual({ privateKey, compressed });
    }
  });
}

it('rejects invalid WIF scalars, versions, lengths and compression markers', () => {
  for (const d of [0n, N, -1n]) {
    expect(() => encodeWif(d, { compressed: true, network: 'mainnet' })).toThrow();
  }
  for (const d of [0n, N]) {
    const encoded = base58CheckEncode(new Uint8Array([0x80, ...bigIntToBytes(d)]));
    expect(() => decodeWif(encoded, 'mainnet')).toThrow(/key/i);
  }
  for (const bytes of [
    new Uint8Array(32), new Uint8Array(35),
    new Uint8Array([0x81, ...bigIntToBytes(1n)]),
    new Uint8Array([0x80, ...bigIntToBytes(1n), 2]),
  ]) expect(() => decodeWif(base58CheckEncode(bytes), 'mainnet')).toThrow();
  const encoded = encodeWif(1n, { compressed: true, network: 'mainnet' });
  expect(() => decodeWif(encoded, 'testnet')).toThrow(/network|version/i);
});

it('hashes script bytes directly and requires a valid compressed key for P2WPKH', () => {
  const script = hexToBytes('51');
  expect(decodeAddress(p2shAddress(script, 'mainnet'), 'mainnet'))
    .toEqual({ type: 'p2sh', hash: hash160(script) });
  expect(decodeAddress(p2wshAddress(script, 'mainnet'), 'mainnet'))
    .toEqual({ type: 'witness', version: 0, program: sha256(script) });
  expect(() => p2wpkhAddress(encodePoint(G, false), 'mainnet')).toThrow(/compressed/i);
  expect(() => p2wpkhAddress(new Uint8Array(33), 'mainnet')).toThrow();
  expect(() => p2pkhAddress(new Uint8Array(33), 'mainnet')).toThrow();
});

it('round-trips legacy and all witness versions on every network', () => {
  const addresses: Address[] = [
    { type: 'p2pkh', hash: new Uint8Array(20) }, { type: 'p2sh', hash: new Uint8Array(20) },
    { type: 'witness', version: 0, program: new Uint8Array(20) },
    { type: 'witness', version: 0, program: new Uint8Array(32) },
  ];
  for (let version = 1; version <= 16; version++) for (const size of [2, 20, 32, 40]) {
    addresses.push({ type: 'witness', version, program: new Uint8Array(size).fill(version) });
  }
  for (const address of addresses) for (const network of networks) {
    const encoded = encodeAddress(address, network);
    expect(decodeAddress(encoded, network)).toEqual(address);
    expect(scriptPubKeyToAddress(addressToScriptPubKey(address))).toEqual(address);
    if (network === 'mainnet') expect(() => decodeAddress(encoded, 'testnet')).toThrow();
    else expect(() => decodeAddress(encoded, 'mainnet')).toThrow();
  }
});

it('rejects noncanonical scripts and invalid address lengths/versions', () => {
  const invalid: Address[] = [
    { type: 'p2pkh', hash: new Uint8Array(19) }, { type: 'p2sh', hash: new Uint8Array(21) },
    ...[-1, 17, 0.5, NaN].map(version => ({
      type: 'witness' as const, version, program: new Uint8Array(20),
    })),
    ...[0, 1, 41].map(size => ({ type: 'witness' as const, version: 1, program: new Uint8Array(size) })),
    { type: 'witness', version: 0, program: new Uint8Array(2) },
  ];
  for (const address of invalid) {
    expect(() => encodeAddress(address, 'mainnet')).toThrow();
    expect(() => addressToScriptPubKey(address)).toThrow();
  }
  for (const hex of ['', '6a', '0014', '510100', '514c020000', '61020000', '50020000', '00020000']) {
    expect(scriptPubKeyToAddress(hexToBytes(hex))).toBeNull();
  }
  for (const hex of ['0014' + '00'.repeat(21), 'a914' + '00'.repeat(20) + '88']) {
    expect(scriptPubKeyToAddress(hexToBytes(hex))).toBeNull();
  }
});

it('rejects correct checksums with the wrong witness variant or network HRP', () => {
  for (const [version, variant] of [[0, 'bech32m'], [1, 'bech32']] as const) {
    const encoded = bech32Encode('bc', [version, ...convertBits(new Uint8Array(20), 8, 5, true)], variant);
    expect(() => decodeAddress(encoded, 'mainnet')).toThrow(/variant|checksum/i);
  }
  const encoded = p2wpkhAddress(encodePoint(G), 'testnet');
  expect(() => decodeAddress(encoded, 'regtest')).toThrow(/network|HRP/i);
  expect(() => decodeAddress(encoded.slice(0, -1) + 'q', 'testnet')).toThrow(/checksum/i);
  expect(() => decodeAddress(bech32Encode('bc', [], 'bech32'), 'mainnet')).toThrow();
  expect(() => decodeAddress(base58CheckEncode(new Uint8Array(21).fill(1)), 'mainnet')).toThrow();
});

it('returns frozen addresses with defensive byte copies, even from Node Buffers', () => {
  for (const hex of ['76a914' + '11'.repeat(20) + '88ac', 'a914' + '11'.repeat(20) + '87',
    '5120' + '11'.repeat(32)]) {
    const source = Buffer.from(hex, 'hex');
    const address = scriptPubKeyToAddress(source)!;
    source.fill(0);
    expect(Object.isFrozen(address)).toBe(true);
    (address.type === 'witness' ? address.program : address.hash).fill(0);
    expect(addressToScriptPubKey(address)).toEqual(hexToBytes(hex));
    const decoded = decodeAddress(encodeAddress(address, 'mainnet'), 'mainnet');
    (decoded.type === 'witness' ? decoded.program : decoded.hash).fill(0);
    expect(addressToScriptPubKey(decoded)).toEqual(hexToBytes(hex));
  }
  expect(Object.isFrozen(NETWORKS)).toBe(true);
  expect(Object.isFrozen(NETWORKS.mainnet)).toBe(true);
  expect(Object.isFrozen(decodeWif(encodeWif(1n, { compressed: true, network: 'mainnet' }), 'mainnet')))
    .toBe(true);
});
