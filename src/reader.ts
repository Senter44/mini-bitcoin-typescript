export type ReadResult<T> = Readonly<{ value: T; next: number }>;

/** Copy the requested range; never alias the source (including Node Buffers). */
export function readBytes(bytes: Uint8Array, length: number, offset = 0): ReadResult<Uint8Array> {
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length) || length < 0) {
    throw new RangeError('Invalid byte offset or length');
  }
  if (offset > bytes.length || length > bytes.length - offset) {
    throw new RangeError(`Truncated bytes at offset ${offset}: need ${length}`);
  }
  return { value: new Uint8Array(bytes.subarray(offset, offset + length)), next: offset + length };
}

export function readU8(bytes: Uint8Array, offset = 0): ReadResult<number> {
  const result = readBytes(bytes, 1, offset);
  return { value: result.value[0]!, next: result.next };
}

function readUnsignedLE(bytes: Uint8Array, width: number, offset: number): ReadResult<bigint> {
  const result = readBytes(bytes, width, offset);
  let value = 0n;
  for (let i = width - 1; i >= 0; i--) value = (value << 8n) | BigInt(result.value[i]!);
  return { value, next: result.next };
}

export function readU32LE(bytes: Uint8Array, offset = 0): ReadResult<number> {
  const result = readUnsignedLE(bytes, 4, offset);
  return { value: Number(result.value), next: result.next };
}

export function readU64LE(bytes: Uint8Array, offset = 0): ReadResult<bigint> {
  return readUnsignedLE(bytes, 8, offset);
}

/** CompactSize is unsigned and canonical, and stays bigint even above 2^53. */
export function readCompactSize(bytes: Uint8Array, offset = 0): ReadResult<bigint> {
  const prefix = readU8(bytes, offset);
  if (prefix.value < 0xfd) return { value: BigInt(prefix.value), next: prefix.next };
  const width = prefix.value === 0xfd ? 2 : prefix.value === 0xfe ? 4 : 8;
  const result = readUnsignedLE(bytes, width, prefix.next);
  const minimum = width === 2 ? 253n : width === 4 ? 65536n : 0x100000000n;
  if (result.value < minimum) throw new RangeError('Non-canonical CompactSize');
  return result;
}

/** Bound counts by remaining bytes before converting to number or allocating. */
export function readCount(bytes: Uint8Array, offset: number, minimumSize = 1): ReadResult<number> {
  const count = readCompactSize(bytes, offset);
  if (count.value > BigInt(Math.floor((bytes.length - count.next) / minimumSize))) {
    throw new RangeError('Truncated bytes for CompactSize count');
  }
  return { value: Number(count.value), next: count.next };
}
