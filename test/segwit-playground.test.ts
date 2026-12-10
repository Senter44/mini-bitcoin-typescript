import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { annotateTransaction } from '../playground/lib/annotate.js';
import { hexToBytes } from '../src/index.js';
import { fixture } from './segwit-fixtures.js';
import type { Spend } from './segwit-fixtures.js';

it('keeps playground picks exactly equal to the authoritative fixture entries', () => {
  const picks = JSON.parse(readFileSync(new URL('../playground/data/segwit-picks.json',
    import.meta.url), 'utf8')) as {
      spends: Spend[]; prevTxs: Record<string, string>; blocks: typeof fixture.blocks;
    };
  expect(picks.spends).toHaveLength(4);
  expect(picks.blocks).toEqual([fixture.blocks.find(b => b.height === 620394)]);
  const needed = new Set<string>();
  for (const spend of picks.spends) {
    expect(spend).toEqual(fixture.spends.find(s => s.txid === spend.txid));
    spend.inputs.forEach(input => needed.add(input.prevTxid));
  }
  expect(Object.keys(picks.prevTxs).sort()).toEqual([...needed].sort());
  for (const id of needed) expect(picks.prevTxs[id]).toBe(fixture.prevTxs[id]);
  expect(picks.spends.some(s => s.txid.startsWith('dcb02876'))).toBe(true);
  for (const type of ['v0_p2wpkh', 'p2sh-p2wpkh', 'v0_p2wsh']) {
    expect(picks.spends.some(s => s.inputs.some(i => i.prevType === type))).toBe(true);
  }
});

it('labels every witness byte, signatures, keys and multisig scripts without gaps', () => {
  for (const type of ['v0_p2wpkh', 'p2sh-p2wsh', 'v0_p2wsh']) {
    const spend = fixture.spends.find(s => s.inputs.some(i => i.prevType === type))!;
    const raw = hexToBytes(spend.rawHex);
    const fields = annotateTransaction(raw);
    let offset = 0;
    for (const field of fields) { expect(field.start).toBe(offset); offset = field.end; }
    expect(offset).toBe(raw.length);
    for (const name of ['marker', 'flag', 'witness-count', 'witness-length', 'witness-item']) {
      expect(fields.some(f => f.field === name)).toBe(true);
    }
    expect(fields.some(f => /signature/i.test(f.detail))).toBe(true);
    expect(fields.some(f => new RegExp(type === 'v0_p2wpkh' ? 'public key' : 'multisig').test(f.detail)))
      .toBe(true);
  }
});
