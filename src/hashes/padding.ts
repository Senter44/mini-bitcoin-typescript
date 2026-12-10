/** Merkle-Damgard padding: one 1 bit, zeros, then the original bit length in 64 bits. */
export function padded(bytes: Uint8Array, littleEndian: boolean): Uint8Array {
  const result = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64);
  result.set(bytes);
  result[bytes.length] = 0x80;
  new DataView(result.buffer).setBigUint64(result.length - 8, BigInt(bytes.length) * 8n, littleEndian);
  return result;
}
