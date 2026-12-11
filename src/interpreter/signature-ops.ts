import { checkKeyEncoding, checkSignatureEncoding } from './encoding.js';
import { fail } from './errors.js';
import { FLAGS } from './flags.js';
import { decodeNumber, encodeNumber } from './number.js';
import { pushData } from './opcodes.js';
import { findAndDelete } from './script-code.js';
import { boolBytes, need } from './state.js';
import type { EvalContext, EvalState, Stack } from './state.js';

function scriptCode(state: EvalState, ctx: EvalContext, sigs: Stack): Uint8Array {
  let code: Uint8Array = ctx.script.slice(state.codeStart);
  if (ctx.version === 'BASE') for (const sig of sigs) {
    // Empty signatures delete OP_0, too. Never FindAndDelete in SegWit or tapscript.
    const deleted = findAndDelete(code, pushData(sig));
    if (deleted.count && (ctx.flags & FLAGS.CONST_SCRIPTCODE)) fail('SIG_FINDANDDELETE');
    code = deleted.script;
  }
  return code;
}
function ecdsa(sig: Uint8Array, key: Uint8Array, code: Uint8Array, ctx: EvalContext): boolean {
  checkSignatureEncoding(sig, ctx.flags);
  checkKeyEncoding(key, ctx.flags, ctx.version === 'WITNESS_V0');
  return ctx.checker.checkECDSA(sig, key, code, ctx.version);
}
function checksig(sig: Uint8Array, key: Uint8Array, state: EvalState, ctx: EvalContext) {
  if (ctx.version !== 'TAPSCRIPT') {
    const success = ecdsa(sig, key, scriptCode(state, ctx, [sig]), ctx);
    if (!success && sig.length && (ctx.flags & FLAGS.NULLFAIL)) fail('NULLFAIL');
    return { success, exec: state.exec };
  }
  const success = sig.length !== 0;
  const validationWeight = (state.exec.validationWeight ?? 0) - (success ? 50 : 0);
  if (validationWeight < 0) fail('TAPSCRIPT_VALIDATION_WEIGHT');
  if (!key.length) fail('TAPSCRIPT_EMPTY_PUBKEY');
  if (key.length === 32) {
    if (success) ctx.checker.checkSchnorr(sig, key, state.exec);
  } else if (ctx.flags & FLAGS.DISCOURAGE_UPGRADABLE_PUBKEYTYPE) fail('DISCOURAGE_UPGRADABLE_PUBKEYTYPE');
  return { success, exec: { ...state.exec, validationWeight } };
}
export function signatureOp(state: EvalState, ctx: EvalContext, op: number): EvalState {
  const stack = state.stack;
  if (op === 174 || op === 175) return multisig(state, ctx, op);
  if (op === 186 && ctx.version !== 'TAPSCRIPT') fail('BAD_OPCODE');
  need(stack, op === 186 ? 3 : 2);
  const n = op === 186 ? decodeNumber(stack.at(-2)!, !!(ctx.flags & FLAGS.MINIMALDATA)) : 0n;
  const { success, exec } = checksig(stack.at(op === 186 ? -3 : -2)!, stack.at(-1)!, state, ctx);
  if (op === 173 && !success) fail('CHECKSIGVERIFY');
  const result = op === 186 ? encodeNumber(n + BigInt(success)) : boolBytes(success);
  return { ...state, exec,
    stack: [...stack.slice(0, op === 186 ? -3 : -2), ...(op === 173 ? [] : [result])] };
}
function multisigArgs(state: EvalState, ctx: EvalContext) {
  if (ctx.version === 'TAPSCRIPT') fail('TAPSCRIPT_CHECKMULTISIG');
  const s = state.stack; const minimal = !!(ctx.flags & FLAGS.MINIMALDATA);
  need(s, 1);
  const keys = Number(decodeNumber(s.at(-1)!, minimal));
  if (keys < 0 || keys > 20) fail('PUBKEY_COUNT');
  const opCount = state.opCount + keys;
  if (opCount > 201) fail('OP_COUNT');
  need(s, keys + 2);
  const sigs = Number(decodeNumber(s.at(-keys - 2)!, minimal));
  if (sigs < 0 || sigs > keys) fail('SIG_COUNT');
  need(s, keys + sigs + 3);
  return { opCount, keys: s.slice(-keys - 1, -1).reverse(),
    sigs: s.slice(-keys - sigs - 2, -keys - 2).reverse(), count: keys + sigs + 3 };
}
function multisig(state: EvalState, ctx: EvalContext, op: number): EvalState {
  const args = multisigArgs(state, ctx);
  const code = scriptCode(state, ctx, args.sigs);
  let key = 0; let sig = 0;
  // Core matches from stack top downward. Encoding-error precedence depends on that order.
  while (sig < args.sigs.length && args.sigs.length - sig <= args.keys.length - key) {
    if (ecdsa(args.sigs[sig]!, args.keys[key++]!, code, ctx)) sig++;
  }
  const success = sig === args.sigs.length;
  if (!success && (ctx.flags & FLAGS.NULLFAIL) && args.sigs.some(s => s.length)) fail('NULLFAIL');
  if ((ctx.flags & FLAGS.NULLDUMMY) && state.stack.at(-args.count)!.length) fail('SIG_NULLDUMMY');
  if (op === 175 && !success) fail('CHECKMULTISIGVERIFY');
  return { ...state, opCount: args.opCount,
    stack: [...state.stack.slice(0, -args.count), ...(op === 175 ? [] : [boolBytes(success)])] };
}
