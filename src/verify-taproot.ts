import { schnorrVerify } from './schnorr.js';
import { taprootSighash } from './sighash.js';
import type { TaprootSigOptions } from './sighash.js';
import { checkTaprootCommitment, TAPSCRIPT_LEAF_VERSION } from './taproot.js';
import type { Transaction, TxOutput } from './transaction.js';
import { bytesToHex } from './bytes.js';
import { checkLockTimeVerify, checkSequenceVerify, decodeScriptNumber, scriptNumberPush }
  from './timelock.js';

type Context = Readonly<{
  tx: Transaction; index: number; prevouts: readonly TxOutput[]; options: TaprootSigOptions;
}>;
const FALSE_TOP = 'Script evaluated without error but finished with a false/empty top stack element';

function checkSignature(signature: Uint8Array, key: Uint8Array, ctx: Context): void {
  if (signature.length !== 64 && signature.length !== 65) throw new Error('Invalid Schnorr signature size');
  const hashType = signature.length === 64 ? 0 : signature[64]!;
  // An explicit DEFAULT byte would malleate wtxid without changing the signature: reject it.
  if (signature.length === 65 && hashType === 0) throw new Error('Invalid Schnorr signature hash type');
  let digest: Uint8Array;
  try { digest = taprootSighash(ctx.tx, ctx.index, ctx.prevouts, hashType, ctx.options); }
  catch { throw new Error('Invalid Schnorr signature hash type'); }
  if (!schnorrVerify(signature.slice(0, 64), digest, key)) throw new Error('Invalid Schnorr signature');
}

type Template = Readonly<{
  keys: readonly Uint8Array[]; m: number; lock?: Readonly<{ n: bigint; opcode: number }>;
}>;

function lockTemplate(script: Uint8Array): Template | null {
  // The suffix is exactly CLTV|CSV DROP <32-byte key> CHECKSIG; no branches or general execution.
  const end = script.length - 36;
  if (end < 1 || ![0xb1, 0xb2].includes(script[end]!) || script[end + 1] !== 0x75) return null;
  const prefix = script.slice(0, end); const op = prefix[0]!;
  let n: bigint;
  if (prefix.length === 1 && (op === 0 || op === 0x4f || (op >= 0x51 && op <= 0x60))) {
    n = op === 0 ? 0n : op === 0x4f ? -1n : BigInt(op - 0x50);
  } else {
    if (op < 1 || op > 5 || prefix.length !== op + 1) throw new Error('Unsupported tapscript template');
    n = decodeScriptNumber(prefix.slice(1));
  }
  if (bytesToHex(scriptNumberPush(n)) !== bytesToHex(prefix)) {
    throw new Error('Unsupported tapscript template');
  }
  const tail = template(script.slice(end + 2));
  return { ...tail, lock: { n, opcode: script[end]! } };
}

function template(script: Uint8Array): Template {
  const locked = lockTemplate(script);
  if (locked) return locked;
  const single = script.length === 34;
  const n = single ? 1 : (script.length - 2) / 34;
  const m = single ? 1 : script[script.length - 2]! - 0x50;
  if (!single && (!Number.isInteger(n) || n < 2 || n > 16 || m < 1 || m > n || script.at(-1) !== 0x9c)) {
    throw new Error('Unsupported tapscript template');
  }
  const keys: Uint8Array[] = [];
  for (let i = 0; i < n; i++) {
    const start = i * 34;
    if (script[start] !== 32 || script[start + 33] !== (i === 0 ? 0xac : 0xba)) {
      throw new Error('Unsupported tapscript template');
    }
    keys.push(script.slice(start + 1, start + 33));
  }
  return { keys, m };
}

function execute(script: Uint8Array, stack: readonly Uint8Array[], ctx: Context): void {
  const { keys, m, lock } = template(script);
  // CLTV/CSV leave n on the stack; DROP removes it before CHECKSIG consumes a signature.
  if (lock) (lock.opcode === 0xb1 ? checkLockTimeVerify : checkSequenceVerify)(lock.n, ctx.tx, ctx.index);
  let count = 0;
  for (const [i, key] of keys.entries()) {
    // CHECKSIGADD consumes the first key's signature from the TOP, so witness order is reversed.
    const signature = stack[stack.length - 1 - i];
    if (signature === undefined) throw new Error('Operation not valid with the current stack size');
    // Empty means "no"; a nonempty invalid signature aborts before any later stack error.
    if (signature.length !== 0) { checkSignature(signature, key, ctx); count++; }
  }
  if (stack.length > keys.length) throw new Error('Stack size must be exactly one after execution');
  if (count !== m) throw new Error(FALSE_TOP);
  // Budget starts at 50 + witness bytes. Each nonempty signature adds >=65 bytes but costs only 50;
  // these two templates cannot exhaust it, so we omit the validation-weight accounting.
}

/** Called only for a native version-1, 32-byte witness program. Throws Core's ScriptErrorString text. */
export function verifyTaproot(
  tx: Transaction, index: number, outputKey: Uint8Array, prevouts: readonly TxOutput[],
): void {
  let stack = tx.inputs[index]!.witness;
  if (stack.length === 0) throw new Error('Witness program was passed an empty witness');
  // A lone 0x50-prefixed item is a signature, never an annex.
  const annex = stack.length >= 2 && stack.at(-1)![0] === 0x50 ? stack.at(-1) : undefined;
  if (annex !== undefined) stack = stack.slice(0, -1);
  const ctx: Context = { tx, index, prevouts, options: annex === undefined ? {} : { annex } };
  if (stack.length === 1) { checkSignature(stack[0]!, outputKey, ctx); return; }
  const script = stack.at(-2)!;
  const commitment = checkTaprootCommitment(outputKey, script, stack.at(-1)!);
  if (commitment.leafVersion !== TAPSCRIPT_LEAF_VERSION) throw new Error('Unsupported leaf version');
  execute(script, stack.slice(0, -2), { ...ctx, options: { ...ctx.options, leafHash: commitment.leafHash } });
}
