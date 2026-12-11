import { expect, it } from 'vitest';
import { hexToBytes } from '../src/bytes.js';
import { parseAsm } from '../src/interpreter/asm.js';
import { rejectingChecker } from '../src/interpreter/checker.js';
import type { TraceStep } from '../src/interpreter/eval.js';
import { blockFlags } from '../src/interpreter/flags.js';
import { verifyScript } from '../src/interpreter/verify.js';
import { itemText, stackText, stepName, visibleSteps } from '../playground/lib/script-text.js';

it('names direct pushes by size instead of Core\'s OP_UNKNOWN', () => {
  expect(stepName(0x20)).toBe('push 32 bytes');
  expect(stepName(0x01)).toBe('push 1 byte');
  expect(stepName(0x4b)).toBe('push 75 bytes');
  // Everything else keeps Core's GetOpName text, where small numbers are named by their value.
  const others = [[0x00, '0'], [0x4c, 'OP_PUSHDATA1'], [0x51, '1'], [0xa8, 'OP_SHA256']] as const;
  for (const [op, name] of others) expect(stepName(op)).toBe(name);
});

it('shortens long stack items and keeps short ones whole', () => {
  expect(itemText(new Uint8Array())).toBe('(empty)');
  expect(itemText(hexToBytes('0102'))).toBe('0102');
  expect(itemText(new Uint8Array(24).fill(0xab))).toBe('ab'.repeat(24));
  expect(itemText(new Uint8Array(520).fill(0xab))).toBe(`${'ab'.repeat(16)}… (520 bytes)`);
});
it('lists the stack top first and counts the items it leaves out', () => {
  const stack = Array.from({ length: 10 }, (_, i) => new Uint8Array([i]));
  expect(stackText(stack)).toBe('[09, 08, 07, 06, 05, 04, 03, 02, … 2 more]');
  expect(stackText(stack.slice(0, 2))).toBe('[01, 00]');
  expect(stackText([])).toBe('[]');
});
it('caps the listed steps and reports how many are hidden', () => {
  expect(visibleSteps([1, 2, 3])).toEqual({ shown: [1, 2, 3], hidden: 0 });
  const view = visibleSteps(Array.from({ length: 305 }, (_, i) => i));
  expect(view.shown).toHaveLength(300);
  expect(view.hidden).toBe(5);
});
it('keeps the heaviest 10,000-character sandbox run small enough to render', () => {
  // Measured before the fix: this run printed 7.4 MB of stack text into the page.
  const unlocking = parseAsm(Array(9).fill('0x4d0802' + 'aa'.repeat(520)).join(' '));
  const locking = parseAsm(`${Array(64).fill('3DUP').join(' ')} DEPTH`);
  const steps: TraceStep[] = [];
  const result = verifyScript(unlocking, locking, [], blockFlags(), rejectingChecker, s => steps.push(s));
  expect(result).toEqual({ ok: true });
  const text = visibleSteps(steps).shown.map(s => stackText(s.stack)).join('\n');
  expect(text.length).toBeLessThan(50_000);
});
