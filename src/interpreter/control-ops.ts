import { fail } from './errors.js';
import { FLAGS } from './flags.js';
import { castToBool, decodeNumber } from './number.js';
import { need } from './state.js';
import type { EvalContext, EvalState } from './state.js';

export function conditionOp(state: EvalState, ctx: EvalContext, op: number): EvalState {
  const active = state.conditions.every(Boolean);
  if (op === 99 || op === 100) {
    let value = false;
    if (active) {
      need(state.stack, 1);
      const arg = state.stack.at(-1)!;
      const minimal = arg.length === 0 || (arg.length === 1 && arg[0] === 1);
      if (!minimal && ctx.version === 'TAPSCRIPT') fail('TAPSCRIPT_MINIMALIF');
      if (!minimal && ctx.version === 'WITNESS_V0' && (ctx.flags & FLAGS.MINIMALIF)) fail('MINIMALIF');
      value = castToBool(arg) !== (op === 100);
    }
    return { ...state, stack: active ? state.stack.slice(0, -1) : state.stack,
      conditions: [...state.conditions, value] };
  }
  // VERIF and VERNOTIF fail even when the surrounding branch is skipped.
  if (op === 101 || op === 102) return fail('BAD_OPCODE');
  if (!state.conditions.length) return fail('UNBALANCED_CONDITIONAL');
  return { ...state, conditions: op === 103
    ? [...state.conditions.slice(0, -1), !state.conditions.at(-1)] : state.conditions.slice(0, -1) };
}
export function lockOp(state: EvalState, ctx: EvalContext, op: number): EvalState {
  const flag = op === 177 ? FLAGS.CHECKLOCKTIMEVERIFY : FLAGS.CHECKSEQUENCEVERIFY;
  if (!(ctx.flags & flag)) return state;
  need(state.stack, 1);
  const n = decodeNumber(state.stack.at(-1)!, !!(ctx.flags & FLAGS.MINIMALDATA), 5);
  if (n < 0n) fail('NEGATIVE_LOCKTIME');
  // CSV's disable bit is a NOP, but only after checking for a negative number.
  if (op === 178 && (n & 0x80000000n)) return state;
  const valid = op === 177 ? ctx.checker.checkLockTime(n) : ctx.checker.checkSequence(n);
  // The checker rejects a final sequence even if CLTV's lock time has been reached.
  if (!valid) fail('UNSATISFIED_LOCKTIME');
  return state;
}
