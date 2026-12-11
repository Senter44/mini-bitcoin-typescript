import { readFileSync } from 'node:fs';
import { hexToBytes } from '../src/bytes.js';
import { hash256 } from '../src/hash.js';
import { parseAsm } from '../src/interpreter/asm.js';
import { transactionChecker } from '../src/interpreter/checker.js';
import { parseFlags } from '../src/interpreter/flags.js';
import { xOnly } from '../src/schnorr.js';
import { G } from '../src/point.js';
import { controlBlock, tapLeafHash, taprootTweak } from '../src/taproot.js';
import { serializeWithoutWitness } from '../src/transaction.js';
import type { Transaction } from '../src/transaction.js';

export const readFixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));
type Row = readonly (string | readonly (string | number)[])[];
export const coreRows = (readFixture('core-script-tests') as readonly Row[])
  .filter(r => r.length > 1).map((row, i) => ({ row, i }));
export const hashRows = (readFixture('core-sighash') as
  readonly (readonly [string, string, number, number, string])[]).slice(1);

export function coreCase(row: Row) {
  const wit = Array.isArray(row[0]) ? row[0] as readonly (string | number)[] : [];
  const fields = (wit.length ? row.slice(1) : row) as readonly string[];
  const scriptSig = parseAsm(fields[0]!);
  const leafText = wit.find(w => typeof w === 'string' && w.startsWith('#SCRIPT# '));
  const leaf = { script: leafText ? parseAsm(String(leafText).slice(9)) : new Uint8Array() };
  const internal = xOnly(G);
  const output = fields[1]!.includes('#TAPROOTOUTPUT#')
    ? taprootTweak(internal, tapLeafHash(leaf)).outputKey : new Uint8Array();
  const outputHex = Array.from(output, b => b.toString(16).padStart(2, '0')).join('');
  const scriptPubKey = parseAsm(fields[1]!.replace('#TAPROOTOUTPUT#', `0x${outputHex}`));
  const amount = wit.length ? BigInt(Math.round(Number(wit.at(-1)) * 100000000)) : 0n;
  const witness = wit.slice(0, -1).map(item => item === '#CONTROLBLOCK#'
    ? controlBlock(internal, leaf, []) : String(item).startsWith('#SCRIPT# ')
      ? leaf.script : hexToBytes(String(item)));
  const credit: Transaction = { version: 1, locktime: 0,
    inputs: [{ prevTxid: new Uint8Array(32), vout: 0xffffffff, scriptSig: new Uint8Array(2),
      sequence: 0xffffffff, witness: [] }], outputs: [{ value: amount, scriptPubKey }] };
  const tx: Transaction = { version: 1, locktime: 0,
    inputs: [{ prevTxid: hash256(serializeWithoutWitness(credit)), vout: 0, scriptSig,
      sequence: 0xffffffff, witness }], outputs: [{ value: amount, scriptPubKey: new Uint8Array() }] };
  return { scriptSig, scriptPubKey, witness, flags: parseFlags(fields[2]!), expected: fields[3],
    checker: transactionChecker(tx, 0, amount, credit.outputs) };
}
