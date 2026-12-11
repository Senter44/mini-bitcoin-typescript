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

export function isP2SH(script: Uint8Array): boolean {
  return script.length === 23 && script[0] === 0xa9 && script[1] === 20 && script[22] === 0x87;
}

export function isP2TR(script: Uint8Array): boolean {
  return script.length === 34 && script[0] === 0x51 && script[1] === 32;
}

export function witnessProgram(
  script: Uint8Array,
): Readonly<{ version: number; program: Uint8Array }> | null {
  const opcode = script[0];
  if (opcode === undefined || (opcode !== 0 && (opcode < 0x51 || opcode > 0x60))) return null;
  if (script.length < 4 || script.length > 42 || script[1] !== script.length - 2) return null;
  return Object.freeze({ version: opcode === 0 ? 0 : opcode - 0x50, program: script.slice(2) });
}

export function parseMultisig(
  script: Uint8Array,
): Readonly<{ m: number; keys: readonly Uint8Array[] }> | null {
  const ops = parseScript(script);
  const first = ops[0]; const last = ops.at(-1); const count = ops.at(-2);
  if (first?.kind !== 'opcode' || count?.kind !== 'opcode'
    || last?.kind !== 'opcode' || last.opcode !== 0xae) return null;
  const m = first.opcode - 0x50; const n = count.opcode - 0x50;
  if (m < 1 || n > 16 || m > n || ops.length !== n + 3) return null;
  const keys: Uint8Array[] = [];
  for (const op of ops.slice(1, -2)) {
    if (op.kind !== 'push' || ![33, 65].includes(op.data.length)) return null;
    keys.push(op.data);
  }
  return Object.freeze({ m, get keys() { return Object.freeze(keys.map(key => key.slice())); } });
}
