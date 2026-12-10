import { expect, it, vi } from 'vitest';
vi.mock('node:crypto', () => import('../playground/node-crypto-browser.js'));
import {
  readAddress, ADDRESS_PRESETS, keyAddresses, scriptAddressLabel,
} from '../playground/lib/addresses.js';
import { annotateTransaction } from '../playground/lib/annotate.js';
import { hexToBytes, p2pkhAddress, p2wpkhAddress, encodePoint, G } from '../src/index.js';
import { vectors } from './address-fixtures.js';
import { spends } from './fixtures.js';

it('decodes every preset with the browser hash adapter', () => {
  expect(ADDRESS_PRESETS).toHaveLength(4);
  for (const preset of ADDRESS_PRESETS) {
    const result = readAddress(preset.address);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    expect(result.matches).toHaveLength(1);
    expect(result.matches[0]!.network).toBe('mainnet');
  }
  const witness = readAddress(ADDRESS_PRESETS[2]!.address);
  expect(witness).toMatchObject({ ok: true, matches: [{
    type: 'witness', version: 0, checksum: 'Bech32',
    payload: '751e76e8199196d454941c45d1b3a323f1433bd6',
    scriptPubKey: '0014751e76e8199196d454941c45d1b3a323f1433bd6',
  }] });
  expect(readAddress(ADDRESS_PRESETS[3]!.address)).toMatchObject({
    ok: true, matches: [{ type: 'witness', version: 1, checksum: 'Bech32m' }],
  });
});

it('reports shared legacy prefixes honestly and distinguishes witness HRPs', () => {
  const legacy = readAddress(p2pkhAddress(encodePoint(G), 'testnet'));
  expect(legacy).toMatchObject({ ok: true, matches: [
    { network: 'testnet', type: 'p2pkh', version: null, checksum: 'Base58Check' },
    { network: 'regtest', type: 'p2pkh', version: null, checksum: 'Base58Check' },
  ] });
  for (const network of ['testnet', 'regtest'] as const) {
    const result = readAddress(p2wpkhAddress(encodePoint(G), network));
    expect(result).toMatchObject({ ok: true, matches: [{ network }] });
    if (result.ok) expect(result.matches).toHaveLength(1);
  }
});

it('returns clear failures and the requested caught-typo message', () => {
  expect(readAddress('')).toEqual({ ok: false, error: 'Enter a Bitcoin address' });
  expect(readAddress('not an address')).toMatchObject({ ok: false });
  for (const index of [0, 2]) {
    const address = ADDRESS_PRESETS[index]!.address;
    expect(readAddress(address.slice(0, -1) + (index === 0 ? 'b' : 'q')))
      .toEqual({ ok: false, error: '✗ checksum does not match' });
  }
  expect(readAddress('BC1q' + ADDRESS_PRESETS[2]!.address.slice(4)))
    .toMatchObject({ ok: false, error: expect.stringMatching(/case/i) });
});

it('shows the toy key strings through the same browser crypto path', () => {
  expect(keyAddresses(1n)).toEqual({
    legacy: '1BgGZ9tcN4rm9KBzDn7KprQz87SZ26SAMH',
    uncompressed: '1EHNa6Q4Jz2uvNExL497mE43ikXhwF6kZm',
    segwit: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
    wif: 'KwDiBf89QgGbjEhKnhXJuH7LrciVrZi3qYjgd9M7rFU73sVHnoWn',
  });
});

it('labels addresses, P2PK explorer conventions and unsupported scripts', () => {
  for (const output of vectors.mainnetOutputs) {
    const label = scriptAddressLabel(hexToBytes(output.scriptPubKey));
    if (output.address) expect(label).toBe(output.address);
    else expect(label).toMatch(/^P2PK \(no address; key's P2PKH form: 1.+\)$/u);
  }
  expect(scriptAddressLabel(hexToBytes('6a'))).toBe('No address (unrecognized script)');
  expect(scriptAddressLabel(hexToBytes(vectors.mainnetOutputs[0]!.scriptPubKey)))
    .toContain('1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa');
});

it('ends every output detail with its address or explicit P2PK note', () => {
  for (const spend of spends) {
    const outputs = vectors.mainnetOutputs.filter(output => output.txid === spend.txid);
    const details = annotateTransaction(hexToBytes(spend.rawHex)).filter(s => s.field === 'scriptPubKey');
    expect(details).toHaveLength(outputs.length);
    details.forEach((detail, i) => {
      expect(detail.detail.endsWith(scriptAddressLabel(hexToBytes(outputs[i]!.scriptPubKey)))).toBe(true);
    });
  }
});

// Added by the reviewer: a well-formed Bech32 string with another prefix
// used to read "Invalid Base58 character".
it('names an unknown Bech32 prefix instead of reporting a Base58 error', () => {
  const otherPrefix = vectors.segwit.invalid.find(({ reason }) => reason === 'Invalid human-readable part')!;
  expect(otherPrefix.address.startsWith('tc1')).toBe(true);
  expect(readAddress(otherPrefix.address)).toEqual({
    ok: false, error: '"tc" is not a Bitcoin address prefix (expected bc, tb or bcrt)',
  });
  expect(readAddress('1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNb')).toEqual({
    ok: false, error: '✗ checksum does not match',
  });
});
