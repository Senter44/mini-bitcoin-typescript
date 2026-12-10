import { readBytes, readU8, readU32LE } from './reader.js';

export type ScriptOp = Readonly<{ kind: 'opcode'; opcode: number }>
  | Readonly<{ kind: 'push'; opcode: number; data: Uint8Array }>;

function pushLength(bytes: Uint8Array, opcode: number, offset: number) {
  if (opcode <= 75) return { value: opcode, next: offset };
  if (opcode === 0x4c) return readU8(bytes, offset);
  if (opcode === 0x4e) return readU32LE(bytes, offset);
  const size = readBytes(bytes, 2, offset);
  return { value: size.value[0]! + size.value[1]! * 256, next: size.next };
}

/** Decode syntax only: OP_0 and small-integer opcodes remain plain opcodes. */
export function parseScript(bytes: Uint8Array): readonly ScriptOp[] {
  const ops: ScriptOp[] = [];
  let offset = 0;
  while (offset < bytes.length) {
    const opcode = bytes[offset++]!;
    if (opcode < 1 || opcode > 0x4e) {
      ops.push(Object.freeze({ kind: 'opcode', opcode }));
      continue;
    }
    const length = pushLength(bytes, opcode, offset);
    const data = readBytes(bytes, length.value, length.next);
    ops.push(Object.freeze({ kind: 'push', opcode, get data() { return data.value.slice(); } }));
    offset = data.next;
  }
  return Object.freeze(ops);
}

export function isP2PKH(script: Uint8Array): boolean {
  return script.length === 25 && script[0] === 0x76 && script[1] === 0xa9
    && script[2] === 0x14 && script[23] === 0x88 && script[24] === 0xac;
}

export function isP2PK(script: Uint8Array): boolean {
  return ((script.length === 35 && script[0] === 33) || (script.length === 67 && script[0] === 65))
    && script[script.length - 1] === 0xac;
}
