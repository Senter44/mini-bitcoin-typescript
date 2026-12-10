/** Strict hex without a 0x prefix; empty hex represents empty bytes. */
export function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0 || /[^0-9a-fA-F]/u.test(hex)) {
    throw new TypeError('Expected an even number of hexadecimal digits');
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function bytesToBigInt(bytes: Uint8Array): bigint {
  let result = 0n;
  for (const byte of bytes) result = (result << 8n) | BigInt(byte);
  return result;
}

/** Unsigned, big-endian encoding. Default width is a secp256k1 scalar's 32 bytes. */
export function bigIntToBytes(value: bigint, length = 32): Uint8Array {
  if (!Number.isSafeInteger(length) || length < 1) throw new RangeError('Invalid byte width');
  if (value < 0n || value >= 1n << (8n * BigInt(length))) {
    throw new RangeError('Integer does not fit the unsigned byte width');
  }
  return hexToBytes(value.toString(16).padStart(length * 2, '0'));
}
