import { concat } from '../writer.js';
import { readOp } from './opcodes.js';

export const sameBytes = (a: Uint8Array, b: Uint8Array): boolean =>
  a.length === b.length && a.every((v, i) => v === b[i]);

/** FindAndDelete matches at opcode boundaries, including repeated matches and malformed trailing bytes. */
export function findAndDelete(script: Uint8Array, pattern: Uint8Array) {
  if (!pattern.length) return { script: script.slice(), count: 0 };
  let p = 0; let start = 0; let count = 0;
  const parts: Uint8Array[] = [];
  for (;;) {
    parts.push(script.slice(start, p));
    while (p + pattern.length <= script.length && sameBytes(script.slice(p, p + pattern.length), pattern)) {
      p += pattern.length; count++;
    }
    start = p;
    if (p === script.length) break;
    try { p = readOp(script, p).next; } catch { break; }
  }
  parts.push(script.slice(start));
  return { script: concat(...parts), count };
}
