// Offline, deterministic subset: never fetch or rewrite the authoritative fixture.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';

const fixture = JSON.parse(readFileSync(new URL('../test/fixtures/segwit.json', import.meta.url), 'utf8'));
const types = ['v0_p2wpkh', 'p2sh-p2wpkh', 'v0_p2wsh'];
const spends = types.map(type => fixture.spends.find(s => s.inputs.some(i => i.prevType === type)));
spends.push(fixture.spends.find(s => s.txid.startsWith('dcb02876')));
if (spends.some(s => !s)) throw new Error('A required playground spend is missing');
const ids = [...new Set(spends.flatMap(s => s.inputs.map(i => i.prevTxid)))];
const prevTxs = Object.fromEntries(ids.map(id => [id, fixture.prevTxs[id]]));
const blocks = fixture.blocks.filter(b => b.height === 620394);
if (blocks.length !== 1 || ids.some(id => !prevTxs[id])) throw new Error('Incomplete playground fixture');
mkdirSync(new URL('../playground/data/', import.meta.url), { recursive: true });
writeFileSync(new URL('../playground/data/segwit-picks.json', import.meta.url),
  JSON.stringify({ spends, prevTxs, blocks }) + '\n');
