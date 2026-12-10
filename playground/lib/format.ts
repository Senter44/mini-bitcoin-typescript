import { bytesToHex } from '../../src/index.js';

export function plural(count: number, singular: string, pluralForm = singular + 's'): string {
  return count === 1 ? singular : pluralForm;
}

export function btc(satoshis: bigint): string {
  const value = satoshis < 0n ? -satoshis : satoshis;
  const fraction = (value % 100000000n).toString().padStart(8, '0');
  return `${satoshis < 0n ? '-' : ''}${value / 100000000n}.${fraction} BTC`;
}

/** Parse decimal BTC without rounding through floating point. */
export function parseBtc(value: string): bigint {
  if (!/^\d+(?:\.\d{1,8})?$/u.test(value))
    throw new Error('Enter nonnegative BTC with at most 8 decimal places');

  const [whole, fraction = ''] = value.split('.');
  const result = BigInt(whole!) * 100000000n + BigInt(fraction.padEnd(8, '0'));

  if (result > 0xffffffffffffffffn)
    throw new Error('Amount exceeds the unsigned 64-bit field');

  return result;
}

export function displayHex(bytes: Uint8Array, reverse = false): string {
  return bytesToHex(reverse ? bytes.slice().reverse() : bytes);
}

export function leadingZeroBits(value: bigint): number {
  if (value < 0n || value >= 1n << 256n)
    throw new RangeError('Expected an unsigned 256-bit value');

  return value === 0n ? 256 : 256 - value.toString(2).length;
}

export function duration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0)
    return 'not available';

  const units = [['year', 31557600], ['day', 86400], ['hour', 3600], ['minute', 60]] as const;

  for (const [name, size] of units) {
    if (seconds >= size) {
      const count = (seconds / size).toFixed(1);
      return `${count} ${plural(Number(count), name)}`;
    }
  }

  const count = seconds.toFixed(1);
  return `${count} ${plural(Number(count), 'second')}`;
}
