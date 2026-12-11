import { fail } from './errors.js';
import { castToBool, decodeNumber, encodeNumber } from './number.js';
import { need } from './state.js';
import type { Stack } from './state.js';

export function stackOp(stack: Stack, op: number, minimal: boolean): Stack {
  const required: Readonly<Record<number, number>> = {
    109: 2, 110: 2, 111: 3, 112: 4, 113: 6, 114: 4, 115: 1, 116: 0, 117: 1, 118: 1,
    119: 2, 120: 2, 121: 2, 122: 2, 123: 3, 124: 2, 125: 2, 130: 1,
  };
  need(stack, required[op]!);
  switch (op) {
    case 109: return stack.slice(0, -2);
    case 110: return [...stack, ...stack.slice(-2)];
    case 111: return [...stack, ...stack.slice(-3)];
    case 112: return [...stack, ...stack.slice(-4, -2)];
    case 113: return [...stack.slice(0, -6), ...stack.slice(-4), ...stack.slice(-6, -4)];
    case 114: return [...stack.slice(0, -4), ...stack.slice(-2), ...stack.slice(-4, -2)];
    case 115: return castToBool(stack.at(-1)!) ? [...stack, stack.at(-1)!] : stack;
    case 116: return [...stack, encodeNumber(BigInt(stack.length))];
    case 117: return stack.slice(0, -1);
    case 118: return [...stack, stack.at(-1)!];
    case 119: return [...stack.slice(0, -2), stack.at(-1)!];
    case 120: return [...stack, stack.at(-2)!];
    case 121: case 122: return pick(stack, op === 122, minimal);
    case 123: return [...stack.slice(0, -3), ...stack.slice(-2), stack.at(-3)!];
    case 124: return [...stack.slice(0, -2), stack.at(-1)!, stack.at(-2)!];
    case 125: return [...stack.slice(0, -2), stack.at(-1)!, ...stack.slice(-2)];
    default: return [...stack, encodeNumber(BigInt(stack.at(-1)!.length))]; // OP_SIZE
  }
}
function pick(stack: Stack, roll: boolean, minimal: boolean): Stack {
  const n = Number(decodeNumber(stack.at(-1)!, minimal));
  const rest = stack.slice(0, -1);
  if (n < 0 || n >= rest.length) return fail('INVALID_STACK_OPERATION');
  const index = rest.length - 1 - n;
  return [...(roll ? rest.filter((_, i) => i !== index) : rest), rest[index]!];
}
