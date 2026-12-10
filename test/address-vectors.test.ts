import { expect, it } from 'vitest';
import {
  base58Encode, base58Decode, bech32Encode, bech32Decode, encodeAddress, decodeAddress,
  addressToScriptPubKey, scriptPubKeyToAddress, encodeWif, decodeWif, bigIntToBytes,
  bytesToHex, hexToBytes, p2pkhAddress, parseScript, parseTransaction,
} from '../src/index.js';
import { vectors, networks, chainNetwork } from './address-fixtures.js';
import { spends } from './fixtures.js';

it('keeps the complete Core key vector sets', () => {
  expect(vectors.keyIoValid).toHaveLength(70);
  expect(vectors.keyIoInvalid).toHaveLength(70);
});

vectors.base58.forEach(([hex, encoded], i) => {
  it(`Core Base58 pair ${i}`, () => {
    expect(base58Encode(hexToBytes(hex))).toBe(encoded);
    expect(base58Decode(encoded)).toEqual(hexToBytes(hex));
  });
});

vectors.keyIoValid.forEach(([encoded, hex, meta], i) => {
  it(`Core valid key/address ${i}`, () => {
    const network = chainNetwork[meta.chain];
    if (meta.isPrivkey) {
      const key = decodeWif(encoded, network);
      expect(bytesToHex(bigIntToBytes(key.privateKey))).toBe(hex);
      expect(key.compressed).toBe(meta.isCompressed);
      expect(encodeWif(key.privateKey, { network, compressed: key.compressed })).toBe(encoded);
      expect(() => decodeAddress(encoded, network)).toThrow();
    } else {
      const address = decodeAddress(encoded, network);
      expect(bytesToHex(addressToScriptPubKey(address))).toBe(hex);
      expect(encodeAddress(scriptPubKeyToAddress(hexToBytes(hex))!, network)).toBe(encoded);
      expect(() => decodeWif(encoded, network)).toThrow();
      if (meta.tryCaseFlip) {
        expect(addressToScriptPubKey(decodeAddress(encoded.toUpperCase(), network)))
          .toEqual(hexToBytes(hex));
      }
    }
  });
});

vectors.keyIoInvalid.forEach(([encoded], i) => {
  it(`Core invalid key/address ${i} on every network`, () => {
    for (const network of networks) {
      expect(() => decodeAddress(encoded, network)).toThrow();
      expect(() => decodeWif(encoded, network)).toThrow();
    }
  });
});

for (const variant of ['bech32', 'bech32m'] as const) {
  vectors[variant].valid.forEach((encoded, i) => {
    it(`BIP valid ${variant} checksum ${i}`, () => {
      const decoded = bech32Decode(encoded);
      expect(decoded.variant).toBe(variant);
      expect(bech32Encode(decoded.hrp, decoded.words, variant)).toBe(encoded.toLowerCase());
    });
  });
  vectors[variant].invalid.forEach(({ string, reason }, i) => {
    it(`BIP invalid ${variant} ${i}: ${reason}`, () => {
      expect(() => bech32Decode(string)).toThrow();
    });
  });
}

vectors.segwit.valid.forEach(({ address, scriptPubKey }, i) => {
  it(`BIP 350 valid witness address ${i}`, () => {
    const network = address.toLowerCase().startsWith('bc1') ? 'mainnet' : 'testnet';
    const decoded = decodeAddress(address, network);
    expect(bytesToHex(addressToScriptPubKey(decoded))).toBe(scriptPubKey);
    expect(encodeAddress(decoded, network)).toBe(address.toLowerCase());
  });
});
vectors.segwit.invalid.forEach(({ address, reason }, i) => {
  it(`BIP 350 invalid ${i}: ${reason}`, () => {
    for (const network of networks) expect(() => decodeAddress(address, network)).toThrow();
  });
});

vectors.mainnetOutputs.forEach((output, i) => {
  it(`real mainnet output ${i}`, () => {
    const address = scriptPubKeyToAddress(hexToBytes(output.scriptPubKey));
    expect(address === null ? null : encodeAddress(address, 'mainnet')).toBe(output.address);
  });
});

for (const spend of spends) for (const input of spend.inputs.filter(i => i.prevScriptType === 'p2pkh')) {
  it(`real input pubkey matches spent output ${spend.txid}:${input.index}`, () => {
    const tx = parseTransaction(hexToBytes(spend.rawHex)).tx;
    const pubkey = parseScript(tx.inputs[input.index]!.scriptSig).at(-1)!;
    expect(pubkey.kind).toBe('push');
    if (pubkey.kind !== 'push') throw new Error('Missing public key');
    const previous = vectors.mainnetOutputs.find(
      o => o.txid === input.prevTxid && o.vout === input.prevVout,
    )!;
    expect(p2pkhAddress(pubkey.data, 'mainnet')).toBe(previous.address);
  });
}

it('labels the three famous P2PK keys using their explorer P2PKH forms', () => {
  const expected = [
    '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa',
    '1Q2TWHE3GMdB6BZKafqwxXtWAWgFt5Jvm3',
    '12cbQLTFMXRnSzktFkuoG3eHoMeFtpTu3S',
  ];
  vectors.mainnetOutputs.slice(0, 3).forEach((output, i) => {
    const script = hexToBytes(output.scriptPubKey);
    expect(scriptPubKeyToAddress(script)).toBeNull();
    expect(p2pkhAddress(script.slice(1, -1), 'mainnet')).toBe(expected[i]);
  });
});
