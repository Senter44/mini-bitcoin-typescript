// Downloads public Bitcoin block/tx bytes from mempool.space and writes test fixtures.
// Usage: node scripts/fetch-fixtures.mjs test/fixtures   (needs network; Claude ran it on 2026-12-10)
import { writeFileSync } from 'node:fs';
const API = 'https://mempool.space/api';
const out = process.argv[2];
const get = async (path, kind = 'text') => {
  const r = await fetch(API + path);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return kind === 'json' ? r.json() : kind === 'bin' ? Buffer.from(await r.arrayBuffer()) : (await r.text()).trim();
};
const fetchedAt = new Date().toISOString().slice(0, 10);
const blocks = [];
for (const height of [0, 170, 100000, 100002]) {
  const hash = await get(`/block-height/${height}`);
  const meta = await get(`/block/${hash}`, 'json');
  const raw = await get(`/block/${hash}/raw`, 'bin');
  const txids = await get(`/block/${hash}/txids`, 'json');
  blocks.push({ height, hash, merkleRoot: meta.merkle_root, bits: meta.bits, nonce: meta.nonce, txCount: meta.tx_count, txids, rawHex: raw.toString('hex') });
}
const spends = [];
for (const [label, txid] of [
  ['first person-to-person payment, Satoshi to Hal Finney (P2PK input)', 'f4184fc596403b9d638783cf57adfe4c75c605f6356fbc91338530e9831e9e16'],
  ['block 100002, two P2PKH inputs', '220ebc64e21abece964927322cba69180ed853bb187fbc6923bac7d010b9d87a'],
  ['block 100002, five P2PKH inputs', '21d2eb195736af2a40d42107e6abd59c97eb6cffd4a5a7a7709e86590ae61987'],
]) {
  const meta = await get(`/tx/${txid}`, 'json');
  const inputs = [];
  for (const [index, v] of meta.vin.entries()) {
    inputs.push({ index, prevTxid: v.txid, prevVout: v.vout, prevScriptType: v.prevout.scriptpubkey_type, prevRawHex: await get(`/tx/${v.txid}/hex`) });
  }
  spends.push({ label, txid, blockHeight: meta.status.block_height, rawHex: await get(`/tx/${txid}/hex`), inputs });
}
const source = 'https://mempool.space/api (public Bitcoin mainnet data)';
writeFileSync(`${out}/blocks.json`, JSON.stringify({ source, fetchedAt, note: 'hash, merkleRoot, bits, nonce, txids are as reported by the API: independent expected values.', blocks }, null, 2) + '\n');
writeFileSync(`${out}/spends.json`, JSON.stringify({ source, fetchedAt, note: 'rawHex of each spending tx plus the raw previous tx for every input.', spends }, null, 2) + '\n');
console.log('blocks', blocks.map(b => `${b.height}:${b.rawHex.length / 2}B/${b.txCount}tx`).join(' '));
console.log('spends', spends.map(s => `${s.txid.slice(0, 8)}:${s.inputs.length}in ${s.inputs.map(i => i.prevScriptType).join(',')}`).join(' '));
