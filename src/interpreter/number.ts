import { decodeScriptNumber } from '../timelock.js';
import { fail } from './errors.js';

export function decodeNumber(bytes: Uint8Array, minimal = false, maxSize = 4): bigint {
  if (bytes.length > maxSize) return fail('SCRIPTNUM');
  if (minimal && bytes.length && (bytes.at(-1)! & 0x7f) === 0
    && (bytes.length === 1 || !(bytes.at(-2)! & 0x80))) return fail('SCRIPTNUM');
  return decodeScriptNumber(bytes, maxSize);
}
export function encodeNumber(value: bigint): Uint8Array {
  if (!value) return new Uint8Array();
  let n = value < 0n ? -value : value;
  const bytes: number[] = [];
  while (n) { bytes.push(Number(n & 255n)); n >>= 8n; }
  if (bytes.at(-1)! & 128) bytes.push(value < 0n ? 128 : 0);
  else if (value < 0n) bytes[bytes.length - 1]! |= 128;
  return new Uint8Array(bytes);
}
export function castToBool(bytes: Uint8Array): boolean {
  return bytes.some((b, i) => b !== 0 && !(i === bytes.length - 1 && b === 128));
}
export function checkMinimalPush(data: Uint8Array, opcode: number): boolean {
  if (!data.length) return opcode === 0;
  if (data.length === 1 && data[0]! >= 1 && data[0]! <= 16) return opcode === 80 + data[0]!;
  if (data.length === 1 && data[0] === 129) return opcode === 79;
  if (data.length <= 75) return opcode === data.length;
  if (data.length <= 255) return opcode === 76;
  if (data.length <= 65535) return opcode === 77;
  return true;
}
