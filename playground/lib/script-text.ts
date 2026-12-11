import { bytesToHex } from '../../src/bytes.js';
import { opcodeName } from '../../src/interpreter/opcodes.js';

// The sandbox accepts 10,000 characters per script; these caps keep its trace readable and cheap to render.
export const SHOWN_STACK_ITEMS = 8;
export const SHOWN_STEPS = 300;
const LONG_HEX = 48;
const KEPT_HEX = 32;
const MAX_DIRECT_PUSH = 75;

// Core names opcodes 1-75 OP_UNKNOWN; on the page they are plain pushes of that many bytes.
export function stepName(opcode: number): string {
  if (opcode < 1 || opcode > MAX_DIRECT_PUSH) return opcodeName(opcode);
  return `push ${opcode} byte${opcode === 1 ? '' : 's'}`;
}

export function itemText(item: Uint8Array): string {
  const hex = bytesToHex(item);
  if (!hex) return '(empty)';
  return hex.length > LONG_HEX ? `${hex.slice(0, KEPT_HEX)}… (${item.length} bytes)` : hex;
}
export function stackText(stack: readonly Uint8Array[]): string {
  const top = stack.slice(-SHOWN_STACK_ITEMS).reverse().map(itemText);
  const hidden = stack.length - top.length;
  return `[${top.join(', ')}${hidden ? `, … ${hidden} more` : ''}]`;
}
export function visibleSteps<T>(steps: readonly T[]): Readonly<{ shown: readonly T[]; hidden: number }> {
  return Object.freeze({
    shown: steps.slice(0, SHOWN_STEPS), hidden: Math.max(0, steps.length - SHOWN_STEPS),
  });
}
