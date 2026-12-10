/**
 * Hands-on demos of the mini Bitcoin code, used by `npm run play` and `npm run repl`.
 * Educational code only: never use a real private key or real money with it.
 */
import { readFileSync } from 'node:fs';
import {
  N, sign, verify, publicKeyFromPrivate, encodePoint, encodeDER, bytesToHex, hexToBytes,
  bytesToBigInt, sha256, hash256, parseBlock, blockHash, txid, parseTransaction, parseScript,
  verifyInput, bitsToTarget, checkProofOfWork, serializeHeader,
} from '../src/index.js';
import type { BlockHeader } from '../src/index.js';
import { keyAddresses, scriptAddressLabel } from '../playground/lib/addresses.js';
import { loadSegwitSpends } from './segwit.js';

type BlockFixture = Readonly<{ height: number; rawHex: string }>;
type SpendFixture = Readonly<{
  label: string; rawHex: string; inputs: readonly Readonly<{ index: number; prevRawHex: string }>[];
}>;

const SATS_PER_BTC = 100_000_000n;
const MAX_TOY_ZERO_BITS = 24;
const say = (line = ''): void => { console.log(line); };

function fixture<T>(name: string): T {
  // Compiled to .play/scripts/, so the fixtures are two folders up.
  return JSON.parse(readFileSync(new URL(`../../test/fixtures/${name}`, import.meta.url), 'utf8')) as T;
}
export const loadBlocks = (): readonly BlockFixture[] => fixture<{ blocks: BlockFixture[] }>('blocks.json').blocks;
export const loadSpends = (): readonly SpendFixture[] => fixture<{ spends: SpendFixture[] }>('spends.json').spends;

export const text = (value: string): Uint8Array => new TextEncoder().encode(value);
export const btc = (sats: bigint): string =>
  `${sats / SATS_PER_BTC}.${(sats % SATS_PER_BTC).toString().padStart(8, '0')} BTC`;
/** Leading zero bits of a 256-bit number: more zeros = harder to find. */
export const zeroBits = (value: bigint): number => (value === 0n ? 256 : 256 - value.toString(2).length);
export const headerHashValue = (header: BlockHeader): bigint =>
  bytesToBigInt(hash256(serializeHeader(header)).reverse());

/** Toy "brain wallet": hashing words into a key is UNSAFE for real money. */
export function keyFromWords(words: string): bigint {
  return bytesToBigInt(sha256(text(words))) % (N - 1n) + 1n;
}

export function showKeys(words = 'mini bitcoin'): void {
  const d = keyFromWords(words);
  const q = publicKeyFromPrivate(d);
  say(`\n== Keys from the words "${words}" ==`);
  say(`private key d        ${d.toString(16).padStart(64, '0')}`);
  say(`public key Q = d x G (a point on the curve)`);
  say(`  x                  ${q.x.toString(16).padStart(64, '0')}`);
  say(`  y                  ${q.y.toString(16).padStart(64, '0')}`);
  say(`compressed, 33 bytes ${bytesToHex(encodePoint(q))}`);
  const addresses = keyAddresses(d);
  say('toy key: never fund it');
  say(`P2PKH compressed     ${addresses.legacy}`);
  say(`P2PKH uncompressed   ${addresses.uncompressed}`);
  say(`P2WPKH               ${addresses.segwit}`);
  say(`WIF compressed       ${addresses.wif}`);
}

export function showSign(message = 'hello bitcoin', words = 'mini bitcoin'): void {
  const d = keyFromWords(words);
  const q = publicKeyFromPrivate(d);
  const hash = sha256(text(message));
  const sig = sign(hash, d);
  const tampered = `${message}!`;
  say(`\n== Sign "${message}" with the key from "${words}" ==`);
  say(`SHA-256 of message   ${bytesToHex(hash)}`);
  say(`signature r          ${sig.r.toString(16).padStart(64, '0')}`);
  say(`signature s          ${sig.s.toString(16).padStart(64, '0')}`);
  say(`as DER bytes         ${bytesToHex(encodeDER(sig))}`);
  const row = (label: string, value: string): void => say(`${label.padEnd(36)}-> ${value}`);
  row('verify, same message', String(verify(sig, hash, q)));
  row(`verify, "${tampered}"`, String(verify(sig, sha256(text(tampered)), q)));
  row("verify, someone else's key", String(verify(sig, hash, publicKeyFromPrivate(d % (N - 1n) + 1n))));
  row('sign again: same signature?', `${sign(hash, d).r === sig.r} (RFC 6979 makes it deterministic)`);
}

export function showGenesis(): void {
  const block = parseBlock(hexToBytes(loadBlocks()[0]!.rawHex));
  const coinbase = block.transactions[0]!;
  const pushes = parseScript(coinbase.inputs[0]!.scriptSig).flatMap((op) => (op.kind === 'push' ? [op.data] : []));
  const message = pushes.reduce((longest, data) => (data.length > longest.length ? data : longest));
  say('\n== Block 0, the genesis block ==');
  say(`block hash   ${blockHash(block.header)}`);
  say(`mined at     ${new Date(block.header.timestamp * 1000).toISOString()}`);
  say(`message      "${new TextDecoder().decode(message)}"`);
  say(`reward       ${btc(coinbase.outputs[0]!.value)}`);
  say(`explorer convention: ${scriptAddressLabel(coinbase.outputs[0]!.scriptPubKey)}`);
  say(`proof of work: hash starts with ${zeroBits(headerHashValue(block.header))} zero bits, `
    + `the target needs about ${zeroBits(bitsToTarget(block.header.bits))} -> ${checkProofOfWork(block.header)}`);
}

/** Show a real 2010 payment, check its signatures, then try to forge it. */
export function showTx(which: number | string = 1): void {
  const spends = [...loadSpends(), ...loadSegwitSpends()];
  const choice = Number(which);
  if (!Number.isInteger(choice) || choice < 1 || choice > spends.length) {
    throw new RangeError(`tx takes a number from 1 to ${spends.length}`);
  }
  const spend = spends[choice - 1]!;
  const tx = parseTransaction(hexToBytes(spend.rawHex)).tx;
  say(`\n== Transaction ${choice}: ${spend.label} ==`);
  say(`txid  ${txid(tx)}`);
  for (const [i, output] of tx.outputs.entries()) {
    say(`output ${i}: ${btc(output.value)} · ${scriptAddressLabel(output.scriptPubKey)}`);
  }
  const forged = { ...tx, outputs: tx.outputs.map((o, i) => (i === 0 ? { ...o, value: o.value * 10n } : o)) };
  for (const input of spend.inputs) {
    const prev = parseTransaction(hexToBytes(input.prevRawHex)).tx;
    say(`input ${input.index}: real signature          -> ${JSON.stringify(verifyInput(tx, input.index, prev))}`);
    say(`input ${input.index}: output 0 changed to ${btc(forged.outputs[0]!.value)} -> ${JSON.stringify(verifyInput(forged, input.index, prev))}`);
  }
}

/** Mine a toy block: change the nonce until the header hash starts with enough zero bits. */
export function mine(zeroBitsWanted: number | string = 16): void {
  const wanted = Number(zeroBitsWanted);
  if (!Number.isInteger(wanted) || wanted < 1 || wanted > MAX_TOY_ZERO_BITS) {
    throw new RangeError(`mine takes a whole number of zero bits from 1 to ${MAX_TOY_ZERO_BITS}`);
  }
  const blocks = loadBlocks();
  const base = { ...parseBlock(hexToBytes(blocks[0]!.rawHex)).header, timestamp: Math.floor(Date.now() / 1000) };
  const target = (1n << BigInt(256 - wanted)) - 1n;
  say(`\n== Mining a toy block: hash must start with ${wanted} zero bits (about ${2 ** wanted} tries) ==`);
  const started = performance.now();
  let nonce = 0;
  while (headerHashValue({ ...base, nonce }) > target) nonce++;
  const seconds = (performance.now() - started) / 1000;
  const found = { ...base, nonce };
  const rate = (nonce + 1) / Math.max(seconds, 0.001);
  say(`found nonce ${nonce} after ${nonce + 1} tries in ${seconds.toFixed(2)} s (${Math.round(rate)} hashes/s)`);
  say(`block hash  ${blockHash(found)}`);
  say(`checkProofOfWork -> ${checkProofOfWork(found)} (the header's bits demand far more zeros than ${wanted})`);
  for (const height of [0, 100000]) {
    const bits = zeroBits(bitsToTarget(parseBlock(hexToBytes(blocks.find((b) => b.height === height)!.rawHex)).header.bits));
    say(`at your speed, block ${height}'s difficulty (~${bits} zero bits) would take ~${formatDuration(2 ** bits / rate)}`);
  }
}

function formatDuration(seconds: number): string {
  const units: readonly (readonly [string, number])[] = [['years', 31_557_600], ['days', 86_400], ['hours', 3_600], ['minutes', 60]];
  for (const [name, size] of units) if (seconds >= size) return `${(seconds / size).toFixed(1)} ${name}`;
  return `${seconds.toFixed(1)} seconds`;
}

export function tour(): void {
  showKeys();
  showSign();
  showGenesis();
  showTx(1);
  mine(16);
}
