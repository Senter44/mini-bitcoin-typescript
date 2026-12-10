// Downloads official address/key test vectors and real mainnet output addresses into one fixture.
// Usage: node scripts/fetch-address-vectors.mjs test/fixtures   (needs network; Claude ran it on 2026-12-10)
//
// Sources (all public):
// - Bitcoin Core src/test/data: key_io_valid.json, key_io_invalid.json, base58_encode_decode.json (MIT licence)
// - BIP 173 (Bech32) and BIP 350 (Bech32m) "Test vectors" sections, parsed from the BIP text
// - mempool.space: every output of the fixture transactions, with the address the API reports
import { writeFileSync } from 'node:fs';

const CORE = 'https://raw.githubusercontent.com/bitcoin/bitcoin/master/src/test/data';
const BIPS = 'https://raw.githubusercontent.com/bitcoin/bips/master';
const MEMPOOL = 'https://mempool.space/api';

async function get(url, kind = 'text') {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return kind === 'json' ? response.json() : response.text();
}

// A BIP list line: "* <tt>abc</tt>: reason", optionally with "0x20 + " before or " + 0xFF" after the string.
function parseVectorLine(line) {
  const match = line.match(/^\* (?:0x([0-9A-F]{2}) \+ )?<tt>([^<]*)<\/tt>(?: \+ 0x([0-9A-F]{2}))?(?:: (.*)| .*)?$/u);
  if (!match) return null;
  const [, before, text, after, rest] = match;
  const string = (before ? String.fromCharCode(parseInt(before, 16)) : '') + text +
    (after ? String.fromCharCode(parseInt(after, 16)) : '');
  return { string, rest: rest ?? '' };
}

// Collects the "* ..." lines that follow the first line containing `intro`, up to the next blank-line gap.
function listAfter(text, intro) {
  const lines = text.split(/\r?\n/u);
  const start = lines.findIndex(line => line.includes(intro));
  if (start < 0) throw new Error(`section not found: ${intro}`);
  const items = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('* ')) items.push(parseVectorLine(line));
    else if (items.length > 0 && line.trim() === '') break;
  }
  if (items.includes(null) || items.length === 0) throw new Error(`could not parse list: ${intro}`);
  return items;
}

const segwitValid = rest => {
  const program = rest.match(/^<tt>([0-9a-f]+)<\/tt>$/u);
  if (!program) throw new Error(`bad scriptPubKey: ${rest}`);
  return program[1];
};

const bip173 = await get(`${BIPS}/bip-0173.mediawiki`);
const bip350 = await get(`${BIPS}/bip-0350.mediawiki`);
const bip350Segwit = bip350.slice(bip350.indexOf('v0-v16 native segregated witness addresses'));

const bech32 = {
  valid: listAfter(bip173, 'The following strings are valid Bech32').map(item => item.string),
  invalid: listAfter(bip173, 'not valid Bech32 (with reason')
    .map(item => ({ string: item.string, reason: item.rest })),
};
const bech32m = {
  valid: listAfter(bip350, 'The following strings are valid Bech32m').map(item => item.string),
  invalid: listAfter(bip350, 'not valid Bech32m (with reason')
    .map(item => ({ string: item.string, reason: item.rest })),
};
// BIP 350 supersedes BIP 173's segwit address list (v1+ now uses Bech32m).
const segwit = {
  valid: listAfter(bip350Segwit, 'valid segwit addresses and the scriptPubKey')
    .map(item => ({ address: item.string, scriptPubKey: segwitValid(item.rest) })),
  invalid: listAfter(bip350Segwit, 'invalid segwit addresses and the reason')
    .map(item => ({ address: item.string, reason: item.rest })),
};

const keyIoValid = await get(`${CORE}/key_io_valid.json`, 'json');
const keyIoInvalid = await get(`${CORE}/key_io_invalid.json`, 'json');
const base58 = await get(`${CORE}/base58_encode_decode.json`, 'json');

// Real outputs: the three spends in spends.json, every previous transaction they spend, and the genesis coinbase.
const txids = [
  '4a5e1e4baab89f3a32518a88c31bc87f618f76673e2cc77ab2127b7afdeda33b',
  'f4184fc596403b9d638783cf57adfe4c75c605f6356fbc91338530e9831e9e16',
  '220ebc64e21abece964927322cba69180ed853bb187fbc6923bac7d010b9d87a',
  '21d2eb195736af2a40d42107e6abd59c97eb6cffd4a5a7a7709e86590ae61987',
];
const mainnetOutputs = [];
const seen = new Set();
for (const txid of txids) {
  const tx = await get(`${MEMPOOL}/tx/${txid}`, 'json');
  const related = [tx, ...await Promise.all(tx.vin.filter(input => !input.is_coinbase)
    .map(input => get(`${MEMPOOL}/tx/${input.txid}`, 'json')))];
  for (const each of related) {
    if (seen.has(each.txid)) continue;
    seen.add(each.txid);
    each.vout.forEach((output, vout) => mainnetOutputs.push({
      txid: each.txid,
      vout,
      type: output.scriptpubkey_type,
      scriptPubKey: output.scriptpubkey,
      address: output.scriptpubkey_address ?? null,
    }));
  }
}

const fixture = {
  fetchedAt: new Date().toISOString().slice(0, 10),
  sources: {
    keyIo: `${CORE}/key_io_valid.json, key_io_invalid.json (Bitcoin Core, MIT licence)`,
    base58: `${CORE}/base58_encode_decode.json (Bitcoin Core, MIT licence)`,
    bech32: `${BIPS}/bip-0173.mediawiki and bip-0350.mediawiki, "Test vectors" sections`,
    mainnetOutputs: `${MEMPOOL}/tx/<txid> (scriptpubkey, scriptpubkey_type, scriptpubkey_address)`,
  },
  notes: [
    'keyIoValid entries: [string, hex, { chain, isPrivkey, isCompressed?, tryCaseFlip? }].',
    'For addresses the hex is the scriptPubKey; for private keys (WIF) it is the 32-byte key.',
    'Chains: main; testnet4 and signet share testnet prefixes (tb); regtest uses bcrt for segwit.',
    'keyIoInvalid strings must be rejected as an address and as a private key on every chain.',
    'Some bech32/bech32m invalid strings contain control or non-ASCII characters (0x20, 0x7F, 0x80, 0xFF).',
    'mainnetOutputs.address is what mempool.space reports (null when it reports none).',
  ],
  base58,
  keyIoValid,
  keyIoInvalid,
  bech32,
  bech32m,
  segwit,
  mainnetOutputs,
};
writeFileSync(`${process.argv[2]}/addresses.json`, JSON.stringify(fixture, null, 2) + '\n');
console.log(`base58 ${base58.length}, keyIo ${keyIoValid.length}/${keyIoInvalid.length}, ` +
  `bech32 ${bech32.valid.length}/${bech32.invalid.length}, bech32m ${bech32m.valid.length}/${bech32m.invalid.length}, ` +
  `segwit ${segwit.valid.length}/${segwit.invalid.length}, outputs ${mainnetOutputs.length}`);
