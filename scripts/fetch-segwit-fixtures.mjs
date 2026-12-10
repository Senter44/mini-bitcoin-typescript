// Downloads two small real SegWit-era blocks, their spends, and every previous transaction they spend.
// Usage: node scripts/fetch-segwit-fixtures.mjs test/fixtures   (needs network; Claude ran it on 2026-12-10)
//
// Block 482683 (Sept 2017, weeks after SegWit activated): a tx mixing P2SH-P2WSH and legacy P2SH
// multisig inputs.
// Block 620394 (Feb 2020): native P2WPKH, P2SH-P2WPKH, P2SH-P2WSH 2-of-3 multisig, and legacy P2PKH inputs.
// Two extra spends: native P2WSH 2-of-3 (block 620428) and a 1-of-1 P2SH-P2WSH multisig (block 620246).
import { writeFileSync } from 'node:fs';

const API = 'https://mempool.space/api';
const out = process.argv[2];
const pause = () => new Promise(resolve => setTimeout(resolve, 80));

async function get(path, kind = 'text') {
  await pause();
  const response = await fetch(API + path);
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  if (kind === 'json') return response.json();
  // The raw block endpoint is binary: reading it as text would corrupt it.
  if (kind === 'bytes') return Buffer.from(await response.arrayBuffer());
  return (await response.text()).trim();
}

async function blockTxs(hash) {
  const txs = [];
  for (let start = 0; ; start += 25) {
    const page = await get(`/block/${hash}/txs/${start}`, 'json');
    txs.push(...page);
    if (page.length < 25) return txs;
  }
}

// mempool.space reports P2SH-wrapped SegWit as plain "p2sh"; name the wrapped program explicitly.
function inputType(vin) {
  const type = vin.prevout.scriptpubkey_type;
  if (type !== 'p2sh' || !vin.witness) return type;
  return vin.inner_redeemscript_asm.startsWith('OP_0 OP_PUSHBYTES_20') ? 'p2sh-p2wpkh' : 'p2sh-p2wsh';
}

const blocks = [];
const spendIds = [];
for (const height of [482683, 620394]) {
  const hash = await get(`/block-height/${height}`);
  const meta = await get(`/block/${hash}`, 'json');
  const txs = await blockTxs(hash);
  blocks.push({
    height,
    hash,
    merkleRoot: meta.merkle_root,
    txCount: meta.tx_count,
    size: meta.size,
    weight: meta.weight,
    txs: txs.map(tx => ({ txid: tx.txid, size: tx.size, weight: tx.weight })),
    rawHex: (await get(`/block/${hash}/raw`, 'bytes')).toString('hex'),
  });
  spendIds.push(...txs.slice(1).map(tx => [`block ${height}`, tx.txid]));
}
spendIds.push(
  ['block 620428, native P2WSH 2-of-3 multisig',
    'f4b3e40ffe108420c329a1603d2bc4db54a6018d9d8fcf8915dbc8a9b85a408e'],
  ['block 620246, P2SH-P2WSH 1-of-1 multisig',
    '1c3285b96ea2fe4af61588a7a6da88572a76a2853f957a5e8180129d1fc58767'],
);

const spends = [];
const prevTxs = {};
for (const [where, txid] of spendIds) {
  const tx = await get(`/tx/${txid}`, 'json');
  const inputs = tx.vin.map((vin, index) => ({
    index,
    prevTxid: vin.txid,
    prevVout: vin.vout,
    prevType: inputType(vin),
    value: vin.prevout.value,
  }));
  for (const input of inputs) prevTxs[input.prevTxid] ??= await get(`/tx/${input.prevTxid}/hex`);
  const types = [...new Set(inputs.map(input => input.prevType))].join(' + ');
  spends.push({
    label: `${where}: ${inputs.length} input${inputs.length === 1 ? '' : 's'} (${types})`,
    txid,
    blockHeight: tx.status.block_height,
    size: tx.size,
    weight: tx.weight,
    rawHex: await get(`/tx/${txid}/hex`),
    inputs,
  });
}

// BIP 143 "Example" section: every sigHash with the outpoint, scriptCode, amount and nHashType
// it was computed from.
// Each value is the most recent hex value of that field before the sigHash line, within the same example.
function parseBip143(text) {
  const examples = [];
  let section = '';
  let current = null;
  let pendingField = null;
  const hexValue = rest => (/^[0-9a-f]+$/u.test(rest) ? rest : null);
  for (const raw of text.split(/\r?\n/u)) {
    const line = raw.trim();
    const heading = line.match(/^===\s*(.+?)\s*===$/u);
    if (heading) section = heading[1];
    if (pendingField && hexValue(line.split(' ')[0] ?? '')) {
      current[pendingField] = line.split(' ')[0];
      pendingField = null;
    }
    const unsigned = line.match(/^The following is an unsigned transaction:\s*([0-9a-f]*)$/u);
    if (unsigned) {
      current = { section, unsignedTx: unsigned[1] || null, signedTx: null, cases: [], fields: {} };
      examples.push(current);
      if (!unsigned[1]) pendingField = 'unsignedTx';
      continue;
    }
    const signed = line.match(/^The serialized signed transaction is:\s*([0-9a-f]*)$/u);
    if (signed && current) {
      current.signedTx = signed[1] || null;
      if (!signed[1]) pendingField = 'signedTx';
      continue;
    }
    const field = line.match(/^(outpoint|scriptCode|amount|nHashType|sigHash):\s+(\S+)$/u);
    if (!field || !current || !hexValue(field[2])) continue;
    if (field[1] === 'sigHash') {
      const { outpoint, scriptCode, amount, nHashType } = current.fields;
      current.cases.push({
        outpoint, scriptCodeWithLength: scriptCode, amountLE: amount, hashTypeLE: nHashType,
        sigHash: field[2],
      });
    } else current.fields[field[1]] = field[2];
  }
  return examples.map(({ fields, ...example }) => example);
}

const bip143 = parseBip143(await (await fetch(
  'https://raw.githubusercontent.com/bitcoin/bips/master/bip-0143.mediawiki',
)).text());

const fixture = {
  source: 'https://mempool.space/api (public Bitcoin mainnet data); BIP 143 text for bip143',
  fetchedAt: new Date().toISOString().slice(0, 10),
  notes: [
    'blocks[].rawHex is the full block. hash, merkleRoot, txids, '
      + 'and each tx size/weight are as the API reports.',
    'spends[].inputs[].prevType: p2pkh, p2sh (legacy), p2sh-p2wpkh, p2sh-p2wsh, v0_p2wpkh or v0_p2wsh.',
    'spends[].inputs[].value is the spent amount in satoshis as the API reports (BIP 143 signs it).',
    'prevTxs maps every spent txid to its raw hex (many are SegWit transactions themselves).',
    'API rawHex is the full serialization with witness data; txid excludes witness data, wtxid includes it.',
    'bip143: the BIP 143 examples, as printed: scriptCodeWithLength keeps its CompactSize length prefix,',
    'amountLE and hashTypeLE are little-endian hex, outpoint is txid (internal byte order) + vout LE.',
  ],
  blocks,
  spends,
  prevTxs,
  bip143,
};
writeFileSync(`${out}/segwit.json`, JSON.stringify(fixture, null, 2) + '\n');
const inputCount = spends.reduce((sum, spend) => sum + spend.inputs.length, 0);
const typeCounts = {};
for (const spend of spends) for (const input of spend.inputs) {
  typeCounts[input.prevType] = (typeCounts[input.prevType] ?? 0) + 1;
}
console.log(`blocks ${blocks.map(b => `${b.height}:${b.rawHex.length / 2}B/${b.txs.length}tx`).join(' ')}`);
console.log(`spends ${spends.length}, inputs ${inputCount}, prev txs ${Object.keys(prevTxs).length}`);
console.log(JSON.stringify(typeCounts));
