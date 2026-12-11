import { fail } from './errors.js';
import { decodeNumber, encodeNumber } from './number.js';
import { need } from './state.js';
import type { Stack } from './state.js';

function unary(n: bigint, op: number): bigint {
  switch (op) {
    case 139: return n + 1n;
    case 140: return n - 1n;
    case 143: return -n;
    case 144: return n < 0n ? -n : n;
    case 145: return BigInt(n === 0n);
    default: return BigInt(n !== 0n);
  }
}
function binary(a: bigint, b: bigint, op: number): bigint {
  switch (op) {
    case 147: return a + b;
    case 148: return a - b;
    case 154: return BigInt(a !== 0n && b !== 0n);
    case 155: return BigInt(a !== 0n || b !== 0n);
    case 156: case 157: return BigInt(a === b);
    case 158: return BigInt(a !== b);
    case 159: return BigInt(a < b);
    case 160: return BigInt(a > b);
    case 161: return BigInt(a <= b);
    case 162: return BigInt(a >= b);
    case 163: return a < b ? a : b;
    default: return a > b ? a : b;
  }
}
export function numericOp(stack: Stack, op: number, minimal: boolean): Stack {
  const count = op < 147 ? 1 : op === 165 ? 3 : 2;
  need(stack, count);
  const ns = stack.slice(-count).map(b => decodeNumber(b, minimal));
  const value = count === 1 ? unary(ns[0]!, op) : count === 2 ? binary(ns[0]!, ns[1]!, op)
    : BigInt(ns[1]! <= ns[0]! && ns[0]! < ns[2]!);
  if (op === 157 && value === 0n) fail('NUMEQUALVERIFY');
  return [...stack.slice(0, -count), ...(op === 157 ? [] : [encodeNumber(value)])];
}
