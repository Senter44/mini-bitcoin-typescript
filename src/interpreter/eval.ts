import { hash160, hash256, ripemd160, sha1, sha256 } from '../hash.js';
import type { ExecutionData, SignatureChecker, SigVersion } from './checker.js';
import { conditionOp, lockOp } from './control-ops.js';
import { errorName, fail } from './errors.js';
import type { ScriptErrorName, ScriptResult } from './errors.js';
import { FLAGS } from './flags.js';
import { castToBool, checkMinimalPush, encodeNumber } from './number.js';
import { numericOp } from './numeric-ops.js';
import { readOp } from './opcodes.js';
import type { ReadOp } from './opcodes.js';
import { sameBytes } from './script-code.js';
import { signatureOp } from './signature-ops.js';
import { stackOp } from './stack-ops.js';
import { boolBytes, need, ownStack } from './state.js';
import type { EvalContext, EvalState, Stack } from './state.js';

export type TraceStep = Readonly<{
  position: number; index: number; opcode: number; skipped: boolean; stack: Stack; altStack: Stack;
  error?: ScriptErrorName;
}>;
export type Trace = (step: TraceStep) => void;
export type EvalResult = ScriptResult & Readonly<{ stack: Stack; altStack: Stack; exec: ExecutionData }>;
const disabled = new Set([126, 127, 128, 129, 131, 132, 133, 134, 141, 142, 149, 150, 151, 152, 153]);

function precheck(state: EvalState, ctx: EvalContext, op: ReadOp): EvalState {
  if (op.data.length > 520) fail('PUSH_SIZE');
  const opCount = state.opCount + Number(ctx.version !== 'TAPSCRIPT' && op.opcode > 96);
  if (opCount > 201) fail('OP_COUNT');
  // Disabled opcodes and CONST_SCRIPTCODE are checked before branch skipping.
  if (disabled.has(op.opcode)) fail('DISABLED_OPCODE');
  if (op.opcode === 171 && ctx.version === 'BASE' && (ctx.flags & FLAGS.CONST_SCRIPTCODE)) {
    fail('OP_CODESEPARATOR');
  }
  return { ...state, opCount };
}
function simpleOp(state: EvalState, ctx: EvalContext, opcode: number): EvalState {
  const s = state.stack;
  if (opcode === 105) {
    need(s, 1);
    if (!castToBool(s.at(-1)!)) fail('VERIFY');
    return { ...state, stack: s.slice(0, -1) };
  }
  if (opcode === 106) return fail('OP_RETURN');
  if (opcode === 107) {
    need(s, 1); return { ...state, stack: s.slice(0, -1), alt: [...state.alt, s.at(-1)!] };
  }
  if (opcode === 108) {
    if (!state.alt.length) fail('INVALID_ALTSTACK_OPERATION');
    return { ...state, stack: [...s, state.alt.at(-1)!], alt: state.alt.slice(0, -1) };
  }
  if (opcode === 135 || opcode === 136) {
    need(s, 2);
    const equal = sameBytes(s.at(-2)!, s.at(-1)!);
    if (opcode === 136 && !equal) fail('EQUALVERIFY');
    return { ...state, stack: [...s.slice(0, -2), ...(opcode === 136 ? [] : [boolBytes(equal)])] };
  }
  if (opcode >= 166 && opcode <= 170) {
    need(s, 1);
    const hash = [ripemd160, sha1, sha256, hash160, hash256][opcode - 166]!;
    return { ...state, stack: [...s.slice(0, -1), hash(s.at(-1)!)] };
  }
  if (opcode === 97) return state;
  if (opcode === 176 || (opcode >= 179 && opcode <= 185)) {
    if (ctx.flags & FLAGS.DISCOURAGE_UPGRADABLE_NOPS) fail('DISCOURAGE_UPGRADABLE_NOPS');
    return state;
  }
  return fail('BAD_OPCODE');
}
function execute(state: EvalState, ctx: EvalContext, op: ReadOp, index: number): EvalState {
  const code = op.opcode;
  const active = state.conditions.every(Boolean);
  if (code >= 99 && code <= 104) return conditionOp(state, ctx, code);
  if (!active) return state;
  if (code <= 78) {
    if ((ctx.flags & FLAGS.MINIMALDATA) && !checkMinimalPush(op.data, code)) fail('MINIMALDATA');
    return { ...state, stack: [...state.stack, op.data] };
  }
  if (code === 79 || (code >= 81 && code <= 96)) {
    return { ...state, stack: [...state.stack, encodeNumber(BigInt(code - 80))] };
  }
  if ((code >= 109 && code <= 125) || code === 130) {
    return { ...state, stack: stackOp(state.stack, code, !!(ctx.flags & FLAGS.MINIMALDATA)) };
  }
  if (code >= 139 && code <= 165) {
    return { ...state, stack: numericOp(state.stack, code, !!(ctx.flags & FLAGS.MINIMALDATA)) };
  }
  if (code === 171) return { ...state, codeStart: op.next,
    exec: { ...state.exec, codeSeparatorPosition: index } };
  if ((code >= 172 && code <= 175) || code === 186) return signatureOp(state, ctx, code);
  if (code === 177 || code === 178) return lockOp(state, ctx, code);
  return simpleOp(state, ctx, code);
}
function traceStep(state: EvalState, position: number, index: number, opcode: number,
  skipped: boolean, error?: ScriptErrorName): TraceStep {
  const stack = ownStack(state.stack); const alt = ownStack(state.alt);
  return Object.freeze({ position, index, opcode, skipped, ...(error ? { error } : {}),
    get stack() { return ownStack(stack); }, get altStack() { return ownStack(alt); } });
}
function copyExecution(data: ExecutionData): ExecutionData {
  return Object.freeze({ ...data,
    ...(data.annex ? { annex: data.annex.slice() } : {}),
    ...(data.leafHash ? { leafHash: data.leafHash.slice() } : {}) });
}
/** Immutable transitions keep caller arrays private; trace and result byte arrays are defensive copies. */
export function evalScript(
  stack: Stack, script: Uint8Array, flags: number, checker: SignatureChecker,
  sigVersion: SigVersion = 'BASE', exec: ExecutionData = {}, trace?: Trace,
): EvalResult {
  const code = script.slice();
  const ctx: EvalContext = { script: code, flags, checker, version: sigVersion };
  let state: EvalState = { stack: ownStack(stack), alt: [], conditions: [], opCount: 0, codeStart: 0,
    exec: { ...copyExecution(exec), codeSeparatorPosition: 0xffffffff } };
  let result: ScriptResult = { ok: true };
  try {
    if (sigVersion !== 'TAPSCRIPT' && code.length > 10000) fail('SCRIPT_SIZE');
    for (let position = 0, index = 0; position < code.length; index++) {
      const skipped = !state.conditions.every(Boolean);
      let op: ReadOp;
      try {
        op = readOp(code, position);
        state = execute(precheck(state, ctx, op), ctx, op, index);
        if (state.stack.length + state.alt.length > 1000) fail('STACK_SIZE');
      } catch (error) {
        // A failed immutable transition exposes its last committed stacks, plus the failing opcode.
        trace?.(traceStep(state, position, index, code[position]!, skipped, errorName(error)));
        throw error;
      }
      trace?.(traceStep(state, position, index, op.opcode, skipped));
      position = op.next;
    }
    if (state.conditions.length) fail('UNBALANCED_CONDITIONAL');
  } catch (error) { result = { ok: false, error: errorName(error) }; }
  const owned = ownStack(state.stack); const alt = ownStack(state.alt);
  return Object.freeze({ ...result, get exec() { return copyExecution(state.exec); },
    get stack() { return ownStack(owned); }, get altStack() { return ownStack(alt); } });
}
