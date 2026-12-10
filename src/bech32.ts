export type Bech32Variant = 'bech32' | 'bech32m';
export type Bech32Data = Readonly<{ hrp: string; words: readonly number[]; variant: Bech32Variant }>;

const ALPHABET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const CONSTANTS = Object.freeze({ bech32: 1, bech32m: 0x2bc830a3 });
const GENERATORS = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3] as const;

function polymod(values: readonly number[]): number {
  let check = 1;
  for (const value of values) {
    const top = check >>> 25;
    check = ((check & 0x1ffffff) << 5) ^ value;
    for (let i = 0; i < 5; i++) {
      if ((top >>> i) & 1) check ^= GENERATORS[i]!;
    }
  }
  return check >>> 0;
}

function expandHrp(hrp: string): number[] {
  const codes = Array.from(hrp, character => character.charCodeAt(0));
  return [...codes.map(code => code >>> 5), 0, ...codes.map(code => code & 31)];
}

function lowercase(value: string): string {
  // All uppercase is valid (useful for QR), but mixed case must be rejected before normalization.
  if (value !== value.toLowerCase() && value !== value.toUpperCase()) {
    throw new TypeError('Mixed Bech32 case');
  }
  return value.toLowerCase();
}

function validateHrp(hrp: string): void {
  if (hrp.length < 1 || hrp.length > 83 || /[^\x21-\x7e]/u.test(hrp)) {
    throw new RangeError('Bech32 HRP must be 1-83 printable ASCII characters');
  }
}

export function bech32Encode(hrp: string, words: readonly number[], variant: Bech32Variant): string {
  validateHrp(hrp);
  const normalized = lowercase(hrp);
  if (normalized.length + words.length + 7 > 90) throw new RangeError('Bech32 length exceeds 90');
  if (words.some(word => !Number.isInteger(word) || word < 0 || word > 31)) {
    throw new RangeError('Bech32 words must be 5-bit integers');
  }
  const check = polymod([...expandHrp(normalized), ...words, 0, 0, 0, 0, 0, 0]) ^ CONSTANTS[variant];
  const checksum = Array.from({ length: 6 }, (_, i) => (check >>> (5 * (5 - i))) & 31);
  return normalized + '1' + [...words, ...checksum].map(word => ALPHABET[word]).join('');
}

export function bech32Decode(encoded: string): Bech32Data {
  if (encoded.length > 90) throw new RangeError('Bech32 length exceeds 90');
  // Unicode lowercasing can turn a non-ASCII character into ASCII, in either HRP or data.
  if (/[^\x21-\x7e]/u.test(encoded)) throw new TypeError('Bech32 requires printable ASCII characters');
  const separator = encoded.lastIndexOf('1');
  if (separator < 1 || encoded.length - separator - 1 < 6) {
    throw new TypeError('Missing Bech32 HRP, separator or checksum');
  }
  validateHrp(encoded.slice(0, separator));
  const normalized = lowercase(encoded);
  const hrp = normalized.slice(0, separator);
  const data = Array.from(normalized.slice(separator + 1), character => {
    const word = ALPHABET.indexOf(character);
    if (word < 0) throw new TypeError('Invalid Bech32 data character');
    return word;
  });
  const check = polymod([...expandHrp(hrp), ...data]);
  const variant = check === CONSTANTS.bech32 ? 'bech32' : check === CONSTANTS.bech32m ? 'bech32m' : null;
  if (variant === null) throw new Error('Bech32 checksum does not match');
  return Object.freeze({ hrp, words: Object.freeze(data.slice(0, -6)), variant });
}

/** Regroup 1-8 bit integers. Non-padding decode rejects excess bits and nonzero trailing bits. */
export function convertBits(
  data: Iterable<number>, fromBits: number, toBits: number, pad: boolean,
): readonly number[] {
  if (![fromBits, toBits].every(width => Number.isInteger(width) && width >= 1 && width <= 8)) {
    throw new RangeError('Bit widths must be integers from 1 to 8');
  }
  let accumulator = 0;
  let bits = 0;
  const result: number[] = [];
  const mask = (1 << toBits) - 1;
  const accumulatorMask = (1 << (fromBits + toBits - 1)) - 1;
  for (const value of data) {
    if (!Number.isInteger(value) || value < 0 || value >= 1 << fromBits) {
      throw new RangeError('Value exceeds input bit width');
    }
    accumulator = ((accumulator << fromBits) | value) & accumulatorMask;
    bits += fromBits;
    while (bits >= toBits) {
      bits -= toBits;
      result.push((accumulator >>> bits) & mask);
    }
  }
  if (pad) {
    if (bits > 0) result.push((accumulator << (toBits - bits)) & mask);
  } else if (bits >= fromBits || ((accumulator << (toBits - bits)) & mask) !== 0) {
    // In 5 -> 8 decoding there may be at most four unused bits, and all must be zero.
    throw new Error('Invalid bit padding');
  }
  return Object.freeze(result);
}
