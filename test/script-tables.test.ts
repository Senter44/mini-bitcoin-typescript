import { expect, it } from 'vitest';
import { readFixture } from './script-fixtures.js';
import { parseAsm, formatAsm } from '../src/interpreter/asm.js';
import { FLAGS, FLAG_NAMES, CONSENSUS_FLAGS, POLICY_FLAGS, parseFlags, blockFlags, relayFlags }
  from '../src/interpreter/flags.js';
import { SCRIPT_ERRORS, scriptErrorText, errorName } from '../src/interpreter/errors.js';
import type { ScriptErrorName } from '../src/interpreter/errors.js';
import { opcodeName } from '../src/interpreter/opcodes.js';
import { bytesToHex, hexToBytes } from '../src/bytes.js';

const f = readFixture('scripts') as {
  errors: [ScriptErrorName, string][]; opcodeNames: [number, string][];
  flags: { order: string[]; consensus: string[]; policy: string[] };
  asm: { parse: [string, string | null][]; format: [string, string][] };
};
it('matches all error texts, opcode names, bit positions and flag sets', () => {
  expect(Object.keys(SCRIPT_ERRORS)).toHaveLength(55);
  for (const [name, text] of f.errors) expect(scriptErrorText(name)).toBe(text);
  const names = new Map(f.opcodeNames);
  for (let i = 0; i < 256; i++) expect(opcodeName(i)).toBe(names.get(i) ?? 'OP_UNKNOWN');
  expect(FLAG_NAMES).toEqual(f.flags.order);
  f.flags.order.forEach((name, i) => expect(parseFlags(name)).toBe(1 << i));
  expect(CONSENSUS_FLAGS).toBe(parseFlags(f.flags.consensus.join(',')));
  expect(POLICY_FLAGS).toBe(parseFlags(f.flags.policy.join(',')));
  expect(blockFlags()).toBe(CONSENSUS_FLAGS);
  expect(relayFlags()).toBe(CONSENSUS_FLAGS | POLICY_FLAGS);
  expect(blockFlags(false) & (FLAGS.NULLDUMMY | FLAGS.WITNESS | FLAGS.TAPROOT)).toBe(0);
  expect(relayFlags(false) & FLAGS.CLEANSTACK).toBe(0);
  expect(parseFlags('NONE')).toBe(0);
  expect(() => parseFlags('BOGUS')).toThrow();
  expect(errorName(new Error('unexpected'))).toBe('UNKNOWN_ERROR');
});
it.each(f.asm.parse)('parses Core assembly %s', (asm, hex) => {
  if (hex === null) expect(() => parseAsm(asm)).toThrow();
  else expect(bytesToHex(parseAsm(asm))).toBe(hex);
});
it.each(f.asm.format)('formats Core assembly %s', (hex, asm) => {
  expect(formatAsm(hexToBytes(hex))).toBe(asm);
});
