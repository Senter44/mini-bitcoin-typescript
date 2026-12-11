import { concat, writeU32LE } from '../writer.js';
import { fail } from './errors.js';

// Core's contiguous opcode range, including disabled and reserved instructions.
const names = ('NOP VER IF NOTIF VERIF VERNOTIF ELSE ENDIF VERIFY RETURN TOALTSTACK FROMALTSTACK '
  + '2DROP 2DUP 3DUP 2OVER 2ROT 2SWAP IFDUP DEPTH DROP DUP NIP OVER PICK ROLL ROT SWAP TUCK '
  + 'CAT SUBSTR LEFT RIGHT SIZE INVERT AND OR XOR EQUAL EQUALVERIFY RESERVED1 RESERVED2 '
  + '1ADD 1SUB 2MUL 2DIV NEGATE ABS NOT 0NOTEQUAL ADD SUB MUL DIV MOD LSHIFT RSHIFT BOOLAND BOOLOR '
  + 'NUMEQUAL NUMEQUALVERIFY NUMNOTEQUAL LESSTHAN GREATERTHAN LESSTHANOREQUAL GREATERTHANOREQUAL '
  + 'MIN MAX WITHIN RIPEMD160 SHA1 SHA256 HASH160 HASH256 CODESEPARATOR CHECKSIG CHECKSIGVERIFY '
  + 'CHECKMULTISIG CHECKMULTISIGVERIFY NOP1 CHECKLOCKTIMEVERIFY CHECKSEQUENCEVERIFY '
  + 'NOP4 NOP5 NOP6 NOP7 NOP8 NOP9 NOP10 CHECKSIGADD').split(' ');
export const OPCODES: Readonly<Record<string, number>> = Object.freeze({
  OP_0: 0, OP_PUSHDATA1: 76, OP_PUSHDATA2: 77, OP_PUSHDATA4: 78, OP_1NEGATE: 79, OP_RESERVED: 80,
  ...Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`OP_${i + 1}`, 81 + i])),
  ...Object.fromEntries(names.map((name, i) => [`OP_${name}`, 97 + i])), OP_INVALIDOPCODE: 255,
});
export function opcodeName(opcode: number): string {
  if (opcode === 0) return '0';
  if (opcode === 79) return '-1';
  if (opcode >= 81 && opcode <= 96) return String(opcode - 80);
  if (opcode >= 76 && opcode <= 78) return `OP_PUSHDATA${2 ** (opcode - 76)}`;
  if (opcode === 80) return 'OP_RESERVED';
  if (opcode === 255) return 'OP_INVALIDOPCODE';
  return opcode >= 97 && opcode <= 186 ? `OP_${names[opcode - 97]}` : 'OP_UNKNOWN';
}
export type ReadOp = Readonly<{ position: number; opcode: number; next: number; data: Uint8Array }>;
export function readOp(script: Uint8Array, position = 0): ReadOp {
  if (position < 0 || !Number.isInteger(position) || position >= script.length) return fail('BAD_OPCODE');
  const opcode = script[position]!;
  let next = position + 1;
  let length = opcode <= 75 ? opcode : 0;
  if (opcode >= 76 && opcode <= 78) {
    const width = 2 ** (opcode - 76);
    if (next + width > script.length) return fail('BAD_OPCODE');
    for (let i = 0; i < width; i++) length += script[next + i]! * 2 ** (8 * i);
    next += width;
  }
  if (next + length > script.length) return fail('BAD_OPCODE');
  const data = script.slice(next, next + length);
  return Object.freeze({ position, opcode, next: next + length, get data() { return data.slice(); } });
}
export function pushData(data: Uint8Array): Uint8Array {
  const n = data.length;
  const prefix = n < 76 ? new Uint8Array([n]) : n <= 255 ? new Uint8Array([76, n])
    : n <= 65535 ? new Uint8Array([77, n & 255, n >>> 8]) : concat(new Uint8Array([78]), writeU32LE(n));
  return concat(prefix, data);
}
export function isPushOnly(script: Uint8Array): boolean {
  try {
    for (let p = 0; p < script.length;) {
      const op = readOp(script, p); p = op.next;
      // OP_RESERVED is push-only even though executing it fails.
      if (op.opcode > 96) return false;
    }
    return true;
  } catch { return false; }
}
export function isOpSuccess(op: number): boolean {
  return op === 80 || op === 98 || (op >= 126 && op <= 129) || (op >= 131 && op <= 134)
    || (op >= 137 && op <= 138) || (op >= 141 && op <= 142) || (op >= 149 && op <= 153)
    || (op >= 187 && op <= 254);
}
