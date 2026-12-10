export function concat(...parts: readonly Uint8Array[]): Uint8Array {
  const bytes = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.length; }
  return bytes;
}

function writeUnsignedLE(value: bigint, width: number): Uint8Array {
  if (value < 0n || value >= 1n << BigInt(width * 8)) throw new RangeError('Unsigned integer out of range');
  const bytes = new Uint8Array(width);
  let remaining = value;
  for (let i = 0; i < width; i++) { bytes[i] = Number(remaining & 255n); remaining >>= 8n; }
  return bytes;
}

export function writeU32LE(value: number): Uint8Array {
  if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) throw new RangeError('Invalid u32');
  return writeUnsignedLE(BigInt(value), 4);
}

export function writeU64LE(value: bigint): Uint8Array {
  return writeUnsignedLE(value, 8);
}

export function writeCompactSize(value: bigint): Uint8Array {
  if (value < 0n || value > 0xffffffffffffffffn) throw new RangeError('CompactSize out of range');
  if (value < 253n) return new Uint8Array([Number(value)]);
  const width = value <= 0xffffn ? 2 : value <= 0xffffffffn ? 4 : 8;
  const prefix = width === 2 ? 0xfd : width === 4 ? 0xfe : 0xff;
  return concat(new Uint8Array([prefix]), writeUnsignedLE(value, width));
}
