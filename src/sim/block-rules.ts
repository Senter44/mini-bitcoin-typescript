import {
  blockWeight, checkProofOfWork, checkWitnessCommitment, findWitnessCommitment, merkleRoot,
} from '../block.js';
import type { Block } from '../block.js';
import { bytesToHex, hexToBytes } from '../bytes.js';
import { serializeWithoutWitness, txid } from '../transaction.js';
import type { Transaction } from '../transaction.js';
import { writeCompactSize } from '../writer.js';
import { isCoinbase } from './coinbase.js';
import type { ChainParams } from './params.js';
import { MAX_FUTURE_BLOCK_TIME, MAX_TIMEWARP, difficultyInterval } from './params.js';
import { reject } from './result.js';
import type { Check } from './result.js';

export function hasWitness(tx: Transaction): boolean { return tx.inputs.some(i => i.witness.length > 0); }

export function strippedSize(block: Block): number {
  return 80 + writeCompactSize(BigInt(block.transactions.length)).length
    + block.transactions.reduce((sum, tx) => sum + serializeWithoutWitness(tx).length, 0);
}

function witnessChecks(block: Block, active: boolean): Check {
  // Even a coinbase reserved value counts as witness data before activation.
  if (!active) return block.transactions.some(hasWitness)
    ? reject('unexpected-witness', 'Witness data is forbidden before activation.') : { ok: true };
  const checked = checkWitnessCommitment(block);
  if (checked.ok) return checked;
  const coinbase = block.transactions[0]!;
  const reserved = coinbase.inputs[0]!.witness;
  const code = !findWitnessCommitment(coinbase) ? 'unexpected-witness'
    : reserved.length !== 1 || reserved[0]!.length !== 32 ? 'bad-witness-nonce-size'
      : 'bad-witness-merkle-match';
  return reject(code, `${checked.reason}.`);
}

type HeaderContext = Readonly<{ bits: number; mtp: number; parentTime: number; clock: number | null }>;

function timeChecks(block: Block, params: ChainParams, height: number, ctx: HeaderContext): Check {
  const time = block.header.timestamp;
  // The equality rules differ: MTP <=, BIP 94 <, future >. Future rejection is never cached.
  if (time <= ctx.mtp) return reject('time-too-old', 'Time must be later than the parent median.');
  const periodStart = height % difficultyInterval(params) === 0;
  if (params.enforceBip94 && periodStart && time < ctx.parentTime - MAX_TIMEWARP) {
    return reject('time-timewarp-attack', 'The period starts too far behind its parent.');
  }
  if (ctx.clock !== null && time > ctx.clock + MAX_FUTURE_BLOCK_TIME) {
    return reject('time-too-new', 'Time exceeds this node clock by more than two hours.');
  }
  return { ok: true };
}

export function headerChecks(
  block: Block, params: ChainParams, height: number, active: boolean, ctx?: HeaderContext,
): Check {
  // Core checks proof of work against the block's OWN bits before the contextual expected bits.
  if (!checkProofOfWork(block.header, params.powLimit)) {
    return reject('high-hash', 'The hash exceeds target.');
  }
  if (block.header.bits !== (ctx?.bits ?? params.bits)) {
    return reject('bad-diffbits', 'The difficulty bits are incorrect.');
  }
  if (ctx) {
    const times = timeChecks(block, params, height, ctx);
    if (!times.ok) return times;
  }
  if (!block.transactions.length) return reject('bad-cb-missing', 'The block has no coinbase.');
  const root = merkleRoot(block.transactions.map(tx => hexToBytes(txid(tx)).reverse()));
  if (bytesToHex(root) !== bytesToHex(block.header.merkleRoot)) {
    return reject('bad-txnmrklroot', 'The transaction merkle root does not match.');
  }
  // Core checks stripped length before coinbase and witness checks. Equality is allowed.
  const size = strippedSize(block);
  if (size * 4 > params.maxBlockWeight) {
    return reject('bad-blk-length', 'The stripped block is too large.');
  }
  // Without this fork-block rule the larger-block node could rejoin the original chain.
  if (height === params.forkHeight && size <= 1000000) {
    return reject('fork-block-too-small', 'The first fork block must exceed one million stripped bytes.');
  }
  if (!isCoinbase(block.transactions[0]!)) return reject('bad-cb-missing', 'Coinbase must be first.');
  if (block.transactions.slice(1).some(isCoinbase)) {
    return reject('bad-cb-multiple', 'A block may contain only one coinbase.');
  }
  if (params.ruleset === 'legacy') return { ok: true };
  const witness = witnessChecks(block, active);
  if (!witness.ok) return witness;
  return blockWeight(block) > params.maxBlockWeight
    ? reject('bad-blk-weight', 'The block is too heavy.') : { ok: true };
}
