// Educational SHA-1 for OP_SHA1 in the offline interpreter; never used for new signatures.
const rol = (v: number, bits: number) => (v << bits) | (v >>> (32 - bits));

function compress(words: Uint32Array, initial: readonly number[]): readonly number[] {
  let [a, b, c, d, e] = initial as readonly [number, number, number, number, number];
  for (let t = 0; t < 80; t++) {
    const f = t < 20 ? (b & c) | (~b & d) : t < 40 ? b ^ c ^ d
      : t < 60 ? (b & c) | (b & d) | (c & d) : b ^ c ^ d;
    const k = t < 20 ? 0x5a827999 : t < 40 ? 0x6ed9eba1 : t < 60 ? 0x8f1bbcdc : 0xca62c1d6;
    const next = (rol(a, 5) + f + e + k + words[t]!) >>> 0;
    e = d; d = c; c = rol(b, 30); b = a; a = next;
  }
  return [a, b, c, d, e].map((n, i) => (n + initial[i]!) >>> 0);
}
export function pureSha1(bytes: Uint8Array): Uint8Array {
  const padded = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64);
  padded.set(bytes); padded[bytes.length] = 128;
  const view = new DataView(padded.buffer);
  view.setBigUint64(padded.length - 8, BigInt(bytes.length) * 8n);
  let state: readonly number[] = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  for (let p = 0; p < padded.length; p += 64) {
    const words = new Uint32Array(80);
    for (let t = 0; t < 16; t++) words[t] = view.getUint32(p + 4 * t);
    for (let t = 16; t < 80; t++) {
      words[t] = rol(words[t - 3]! ^ words[t - 8]! ^ words[t - 14]! ^ words[t - 16]!, 1);
    }
    state = compress(words, state);
  }
  const result = new Uint8Array(20); const output = new DataView(result.buffer);
  state.forEach((n, i) => output.setUint32(4 * i, n));
  return result;
}
