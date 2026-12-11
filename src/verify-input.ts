import { bytesToHex } from './bytes.js';
import { decodeDER } from './der.js';
import { verify } from './ecdsa.js';
import { hash160, sha256 } from './hash.js';
import { decodePoint } from './keys.js';
import { isP2PK, isP2PKH, isP2SH, isP2TR, parseScript, parseMultisig, witnessProgram } from './script.js';
import { verifyTaproot } from './verify-taproot.js';
import { legacySighash, segwitSighash } from './sighash.js';
import { txid } from './transaction.js';
import type { Transaction, TxOutput } from './transaction.js';
import { concat } from './writer.js';

export type InputVerification = Readonly<{ ok: true }> | Readonly<{ ok: false; reason: string }>;
type Digest = (signature: Uint8Array) => Uint8Array;
const same = (a: Uint8Array, b: Uint8Array) => bytesToHex(a) === bytesToHex(b);

function pushes(script: Uint8Array): readonly Uint8Array[] {
  return parseScript(script).map(op => {
    if (op.kind === 'push') return op.data;
    if (op.opcode === 0) return new Uint8Array();
    throw new Error('Invalid scriptSig: expected data pushes');
  });
}

function keyPoint(key: Uint8Array, witness: boolean) {
  if (witness && (key.length !== 33 || (key[0] !== 2 && key[0] !== 3))) {
    throw new Error('Witness public key must be compressed');
  }
  return decodePoint(key);
}

function checkSignature(signature: Uint8Array, key: Uint8Array, digest: Digest, witness: boolean): boolean {
  if (signature.length === 0) throw new Error('Missing signature and hash type');
  // Pass the digest unchanged: ECDSA reads it big-endian and does not hash again.
  return verify(decodeDER(signature.slice(0, -1)), digest(signature), keyPoint(key, witness));
}

function checkMultisig(script: Uint8Array, stack: readonly Uint8Array[], digest: Digest, witness: boolean) {
  const template = parseMultisig(script);
  if (!template) throw new Error('Unsupported multisig script');
  if (stack.length !== template.m + 1) throw new Error('Missing or extra multisig signature');
  if (stack[0]!.length !== 0) throw new Error('Multisig dummy must be empty (NULLDUMMY)');
  const keys = template.keys;
  keys.forEach(key => keyPoint(key, witness));
  let next = 0;
  // CHECKMULTISIG matches signatures in key order; skipped keys cannot be revisited.
  for (const signature of stack.slice(1)) {
    let matched = false;
    while (next < keys.length && !matched) {
      matched = checkSignature(signature, keys[next++]!, digest, witness);
    }
    if (!matched) throw new Error('Invalid multisig signature or signature order');
  }
}

function checkTemplate(script: Uint8Array, stack: readonly Uint8Array[], digest: Digest, witness: boolean) {
  const pkh = isP2PKH(script);
  if (!pkh && !isP2PK(script)) return checkMultisig(script, stack, digest, witness);
  if (stack.length !== (pkh ? 2 : 1)) throw new Error('Invalid signature stack: expected template pushes');
  const key = pkh ? stack[1]! : script.slice(1, -1);
  keyPoint(key, witness);
  if (pkh && !same(hash160(key), script.slice(3, 23))) throw new Error('Public key hash160 mismatch');
  if (!checkSignature(stack[0]!, key, digest, witness)) throw new Error('Invalid signature');
}

function checkWitness(tx: Transaction, index: number, script: Uint8Array, amount: bigint) {
  const program = witnessProgram(script)!;
  if (program.version !== 0) throw new Error('Unsupported witness version');
  const stack = tx.inputs[index]!.witness;
  if (stack.length === 0) throw new Error('Missing witness');
  let code: Uint8Array;
  let args = stack;
  if (program.program.length === 20) {
    code = concat(new Uint8Array([0x76, 0xa9, 20]), program.program, new Uint8Array([0x88, 0xac]));
  } else if (program.program.length === 32) {
    code = stack.at(-1)!;
    if (!same(sha256(code), program.program)) throw new Error('WitnessScript sha256 mismatch');
    if (!isP2PK(code) && !parseMultisig(code)) throw new Error('Unsupported witnessScript template');
    args = stack.slice(0, -1);
  } else throw new Error('Invalid v0 witness program length');
  checkTemplate(code, args, sig => segwitSighash(tx, index, code, amount, sig.at(-1)!), true);
}

type SpendOptions = Readonly<{ witness?: boolean; prevouts?: readonly TxOutput[] }>;

function checkSpend(tx: Transaction, index: number, prevout: TxOutput, options: SpendOptions) {
  const witness = options.witness ?? true;
  const input = tx.inputs[index]!;
  let script = prevout.scriptPubKey;
  if (witnessProgram(script)) {
    if (input.scriptSig.length !== 0) throw new Error('Native witness scriptSig must be empty');
    // Before activation, these scripts are anyone-can-spend; ignore the witness stack entirely.
    if (witness && isP2TR(script)) {
      if (!options.prevouts || options.prevouts.length !== tx.inputs.length) {
        throw new Error('Taproot needs every spent output');
      }
      verifyTaproot(tx, index, script.slice(2), options.prevouts);
    } else if (witness) checkWitness(tx, index, script, prevout.value);
    return;
  }
  let stack = pushes(input.scriptSig);
  if (isP2SH(script)) {
    const redeem = stack.at(-1);
    if (!redeem || !same(hash160(redeem), script.slice(2, 22))) {
      throw new Error('RedeemScript hash160 mismatch');
    }
    if (witnessProgram(redeem)) {
      // Wrapped v1 is NOT Taproot; checkWitness intentionally still rejects nonzero versions.
      if (!same(input.scriptSig, concat(new Uint8Array([redeem.length]), redeem))) {
        throw new Error('Wrapped witness scriptSig must be exactly one canonical redeemScript push');
      }
      if (witness) checkWitness(tx, index, redeem, prevout.value);
      return;
    }
    script = redeem; stack = stack.slice(0, -1);
    if (!parseMultisig(script)) throw new Error('Unsupported legacy redeemScript template');
  } else if (!isP2PKH(script) && !isP2PK(script)) throw new Error('Unsupported previous output script');
  if (input.witness.length !== 0) throw new Error('Unexpected witness on legacy input');
  checkTemplate(script, stack, sig => legacySighash(tx, index, script, sig.at(-1)!), false);
}

function failure(error: unknown): InputVerification {
  return { ok: false, reason: error instanceof Error ? error.message : 'Invalid input data' };
}

/** Template verification only, not UTXO availability or a general script interpreter. */
export function verifySpend(
  tx: Transaction, inputIndex: number, prevout: TxOutput, options: SpendOptions = { witness: true },
): InputVerification {
  try {
    if (!Number.isInteger(inputIndex) || inputIndex < 0 || inputIndex >= tx.inputs.length) {
      throw new RangeError('Invalid input index');
    }
    checkSpend(tx, inputIndex, prevout, options);
    return { ok: true };
  } catch (error) { return failure(error); }
}

export function verifyInput(tx: Transaction, inputIndex: number, prevTx: Transaction): InputVerification {
  try {
    if (!Number.isInteger(inputIndex) || inputIndex < 0 || inputIndex >= tx.inputs.length) {
      throw new RangeError('Invalid input index');
    }
    const input = tx.inputs[inputIndex]!;
    // Outpoints store raw digest order; txid returns reversed display hex and ignores witness.
    if (bytesToHex(new Uint8Array(input.prevTxid).reverse()) !== txid(prevTx)) {
      throw new Error('Previous transaction txid does not match outpoint');
    }
    if (!Number.isInteger(input.vout) || input.vout < 0 || input.vout >= prevTx.outputs.length) {
      throw new RangeError('Previous output index out of range');
    }
    return verifySpend(tx, inputIndex, prevTx.outputs[input.vout]!);
  } catch (error) { return failure(error); }
}
