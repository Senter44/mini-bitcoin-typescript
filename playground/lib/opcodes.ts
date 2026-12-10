const OPCODE_NAMES: Readonly<Record<number, string>> = {
  0x00: 'OP_0',
  0x4c: 'OP_PUSHDATA1',
  0x4d: 'OP_PUSHDATA2',
  0x4e: 'OP_PUSHDATA4',
  0x4f: 'OP_1NEGATE',
  0x61: 'OP_NOP',
  0x69: 'OP_VERIFY',
  0x6a: 'OP_RETURN',
  0x76: 'OP_DUP',
  0x87: 'OP_EQUAL',
  0x88: 'OP_EQUALVERIFY',
  0xa6: 'OP_RIPEMD160',
  0xa8: 'OP_SHA256',
  0xa9: 'OP_HASH160',
  0xaa: 'OP_HASH256',
  0xab: 'OP_CODESEPARATOR',
  0xac: 'OP_CHECKSIG',
  0xad: 'OP_CHECKSIGVERIFY',
  0xae: 'OP_CHECKMULTISIG',
  0xaf: 'OP_CHECKMULTISIGVERIFY'
};

export function opcodeName(opcode: number): string {
  if (opcode >= 0x51 && opcode <= 0x60)
    return `OP_${opcode - 0x50}`;

  return OPCODE_NAMES[opcode] ?? `OP_UNKNOWN(0x${opcode.toString(16).padStart(2, '0')})`;
}
