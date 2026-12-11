import { isP2SH, witnessProgram } from '../script.js';
import type { SignatureChecker } from './checker.js';
import { evalScript } from './eval.js';
import type { Trace } from './eval.js';
import { errorName, fail } from './errors.js';
import type { ScriptResult } from './errors.js';
import { FLAGS } from './flags.js';
import { castToBool } from './number.js';
import { isPushOnly, pushData } from './opcodes.js';
import { sameBytes } from './script-code.js';
import type { Stack } from './state.js';
import { verifyWitness } from './witness.js';

function evaluate(stack: Stack, script: Uint8Array, flags: number, checker: SignatureChecker, trace?: Trace) {
  const result = evalScript(stack, script, flags, checker, 'BASE', {}, trace);
  if (!result.ok) return fail(result.error);
  return result.stack;
}
function trueTop(stack: Stack): void {
  if (!stack.length || !castToBool(stack.at(-1)!)) fail('EVAL_FALSE');
}
/** Translate Core VerifyScript's ordering, including the P2SH saved-stack and witness malleability rules. */
export function verifyScript(
  scriptSig: Uint8Array, scriptPubKey: Uint8Array, witness: Stack,
  flags: number, checker: SignatureChecker, trace?: Trace,
): ScriptResult {
  try {
    if ((flags & FLAGS.SIGPUSHONLY) && !isPushOnly(scriptSig)) fail('SIG_PUSHONLY');
    const saved = evaluate([], scriptSig, flags, checker, trace);
    let stack = evaluate(saved, scriptPubKey, flags, checker, trace);
    trueTop(stack);
    let hadWitness = false;
    const native = witnessProgram(scriptPubKey);
    if ((flags & FLAGS.WITNESS) && native) {
      hadWitness = true;
      if (scriptSig.length) fail('WITNESS_MALLEATED');
      verifyWitness(witness, native.version, native.program, flags, checker, false, trace);
      stack = stack.slice(0, 1);
    }
    if ((flags & FLAGS.P2SH) && isP2SH(scriptPubKey)) {
      if (!isPushOnly(scriptSig)) fail('SIG_PUSHONLY');
      const redeem = saved.at(-1)!;
      stack = evaluate(saved.slice(0, -1), redeem, flags, checker, trace);
      trueTop(stack);
      const wrapped = witnessProgram(redeem);
      if ((flags & FLAGS.WITNESS) && wrapped) {
        hadWitness = true;
        if (!sameBytes(scriptSig, pushData(redeem))) fail('WITNESS_MALLEATED_P2SH');
        verifyWitness(witness, wrapped.version, wrapped.program, flags, checker, true, trace);
        stack = stack.slice(0, 1);
      }
    }
    if ((flags & FLAGS.CLEANSTACK) && stack.length !== 1) fail('CLEANSTACK');
    if ((flags & FLAGS.WITNESS) && !hadWitness && witness.length) fail('WITNESS_UNEXPECTED');
    return Object.freeze({ ok: true });
  } catch (error) { return Object.freeze({ ok: false, error: errorName(error) }); }
}
