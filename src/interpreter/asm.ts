import { bytesToHex, hexToBytes } from '../bytes.js';
import { scriptNumberPush } from '../timelock.js';
import { concat } from '../writer.js';
import { decodeNumber } from './number.js';
import { opcodeName, pushData, readOp } from './opcodes.js';

function parseWord(word: string): Uint8Array {
  if (/^-?\d+$/u.test(word)) {
    const n = BigInt(word);
    if (n < -0xffffffffn || n > 0xffffffffn) throw new Error('Script number out of range');
    return scriptNumberPush(n);
  }
  if (/^0x(?:[0-9a-fA-F]{2})+$/u.test(word)) return hexToBytes(word.slice(2));
  if (word.length >= 2 && word.startsWith("'") && word.endsWith("'")) {
    return pushData(new TextEncoder().encode(word.slice(1, -1)));
  }
  for (let op = 80; op <= 185; op++) {
    if (op !== 80 && op < 97) continue;
    const name = opcodeName(op);
    if (word === name || word === name.slice(3)) return new Uint8Array([op]);
  }
  throw new Error(`Unknown script token: ${word.slice(0, 40)}`);
}
/** Core ParseScript splits on whitespace even inside quotes. Raw hex is inserted, not pushed. */
export function parseAsm(text: string): Uint8Array {
  return concat(...text.split(/[ \t\n]/u).filter(Boolean).map(parseWord));
}
export function formatAsm(script: Uint8Array): string {
  const words: string[] = [];
  for (let p = 0; p < script.length;) {
    try {
      const op = readOp(script, p); p = op.next;
      words.push(op.opcode <= 78 ? op.data.length <= 4 ? String(decodeNumber(op.data))
        : bytesToHex(op.data) : opcodeName(op.opcode));
    } catch { words.push('[error]'); break; }
  }
  return words.join(' ');
}
