import { padded } from './padding.js';

// RIPEMD-160 (Dobbertin, Bosselaers, Preneel, 1996): two parallel 80-step lanes.
const LEFT_WORDS = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
  7, 4, 13, 1, 10, 6, 15, 3, 12, 0, 9, 5, 2, 14, 11, 8,
  3, 10, 14, 4, 9, 15, 8, 1, 2, 7, 0, 6, 13, 11, 5, 12,
  1, 9, 11, 10, 0, 8, 12, 4, 13, 3, 7, 15, 14, 5, 6, 2,
  4, 0, 5, 9, 7, 12, 2, 10, 14, 1, 3, 8, 11, 6, 15, 13,
] as const;
const RIGHT_WORDS = [
  5, 14, 7, 0, 9, 2, 11, 4, 13, 6, 15, 8, 1, 10, 3, 12,
  6, 11, 3, 7, 0, 13, 5, 10, 14, 15, 8, 12, 4, 9, 1, 2,
  15, 5, 1, 3, 7, 14, 6, 9, 11, 8, 12, 2, 10, 0, 4, 13,
  8, 6, 4, 1, 3, 11, 15, 0, 5, 12, 2, 13, 9, 7, 10, 14,
  12, 15, 10, 4, 1, 5, 8, 7, 6, 2, 13, 14, 0, 3, 9, 11,
] as const;
const LEFT_ROTATIONS = [
  11, 14, 15, 12, 5, 8, 7, 9, 11, 13, 14, 15, 6, 7, 9, 8,
  7, 6, 8, 13, 11, 9, 7, 15, 7, 12, 15, 9, 11, 7, 13, 12,
  11, 13, 6, 7, 14, 9, 13, 15, 14, 8, 13, 6, 5, 12, 7, 5,
  11, 12, 14, 15, 14, 15, 9, 8, 9, 14, 5, 6, 8, 6, 5, 12,
  9, 15, 5, 11, 6, 8, 13, 12, 5, 12, 13, 14, 11, 8, 5, 6,
] as const;
const RIGHT_ROTATIONS = [
  8, 9, 9, 11, 13, 15, 15, 5, 7, 7, 8, 11, 14, 14, 12, 6,
  9, 13, 15, 7, 12, 8, 9, 11, 7, 7, 12, 7, 6, 15, 13, 11,
  9, 7, 15, 11, 8, 6, 6, 14, 12, 13, 5, 14, 13, 13, 7, 5,
  15, 5, 8, 11, 14, 14, 6, 14, 6, 9, 12, 9, 12, 5, 15, 8,
  8, 5, 12, 9, 12, 5, 14, 6, 8, 13, 6, 5, 15, 13, 11, 11,
] as const;
const LEFT_CONSTANTS = [0, 0x5a827999, 0x6ed9eba1, 0x8f1bbcdc, 0xa953fd4e] as const;
const RIGHT_CONSTANTS = [0x50a28be6, 0x5c4dd124, 0x6d703ef3, 0x7a6d76e9, 0] as const;
const rotateLeft = (word: number, bits: number): number => (word << bits) | (word >>> (32 - bits));

function mix(round: number, x: number, y: number, z: number): number {
  if (round === 0)
    return x ^ y ^ z;

  if (round === 1)
    return (x & y) | (~x & z);

  if (round === 2)
    return (x | ~y) ^ z;

  if (round === 3)
    return (x & z) | (y & ~z);

  return x ^ (y | ~z);
}

function compress(state: Uint32Array, words: Uint32Array): void {
  let [a, b, c, d, e] = Array.from(state) as [number, number, number, number, number];
  let [aa, bb, cc, dd, ee] = [a, b, c, d, e];

  for (let step = 0; step < 80; step++) {
    const round = Math.floor(step / 16);
    const left = (a + mix(round, b, c, d) + words[LEFT_WORDS[step]!]! + LEFT_CONSTANTS[round]!) >>> 0;
    const t = (rotateLeft(left, LEFT_ROTATIONS[step]!) + e) >>> 0;
    a = e;
    e = d;
    d = rotateLeft(c, 10);
    c = b;
    b = t;

    // The right lane uses the Boolean functions in reverse order.
    const right = (
      aa + mix(4 - round, bb, cc, dd) + words[RIGHT_WORDS[step]!]! + RIGHT_CONSTANTS[round]!
    ) >>> 0;

    const tt = (rotateLeft(right, RIGHT_ROTATIONS[step]!) + ee) >>> 0;
    aa = ee;
    ee = dd;
    dd = rotateLeft(cc, 10);
    cc = bb;
    bb = tt;
  }

  // Cross-add the two lanes to the previous chaining state.
  const t = (state[1]! + c + dd) >>> 0;

  state[1] = (state[2]! + d + ee) >>> 0;
  state[2] = (state[3]! + e + aa) >>> 0;
  state[3] = (state[4]! + a + bb) >>> 0;
  state[4] = (state[0]! + b + cc) >>> 0;
  state[0] = t;
}

/** RIPEMD-160 uses little-endian words, bit length and digest output. */
export function pureRipemd160(bytes: Uint8Array): Uint8Array {
  const message = padded(bytes, true);
  const view = new DataView(message.buffer);
  const state = new Uint32Array([0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0]);
  const words = new Uint32Array(16);

  for (let offset = 0; offset < message.length; offset += 64) {
    for (let i = 0; i < 16; i++)
      words[i] = view.getUint32(offset + i * 4, true);

    compress(state, words);
  }

  const result = new Uint8Array(20);
  const output = new DataView(result.buffer);

  for (let i = 0; i < 5; i++)
    output.setUint32(i * 4, state[i]!, true);

  return result;
}
