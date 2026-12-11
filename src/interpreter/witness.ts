import { sha256 } from '../hash.js';
import { checkTaprootCommitment } from '../taproot.js';
import { concat, writeCompactSize } from '../writer.js';
import type { ExecutionData, SignatureChecker, SigVersion } from './checker.js';
import { evalScript } from './eval.js';
import type { Trace } from './eval.js';
import { fail } from './errors.js';
import { FLAGS } from './flags.js';
import { castToBool } from './number.js';
import { isOpSuccess, readOp } from './opcodes.js';
import { sameBytes } from './script-code.js';
import type { Stack } from './state.js';

function successScan(script: Uint8Array, flags: number): boolean {
  // OP_SUCCESS is scanned before execution, initial stack limits, or unbalanced-IF checks.
  for (let p = 0; p < script.length;) {
    const op = readOp(script, p); p = op.next;
    if (!isOpSuccess(op.opcode)) continue;
    if (flags & FLAGS.DISCOURAGE_OP_SUCCESS) fail('DISCOURAGE_OP_SUCCESS');
    return true;
  }
  return false;
}
function executeWitness(
  stack: Stack, script: Uint8Array, flags: number, checker: SignatureChecker,
  version: SigVersion, exec: ExecutionData = {}, trace?: Trace,
): void {
  if (version === 'TAPSCRIPT') {
    if (successScan(script, flags)) return;
    if (stack.length > 1000) fail('STACK_SIZE');
  }
  if (stack.some(item => item.length > 520)) fail('PUSH_SIZE');
  const result = evalScript(stack, script, flags, checker, version, exec, trace);
  if (!result.ok) fail(result.error);
  // CLEANSTACK is consensus inside every witness script, regardless of the policy flag.
  if (result.stack.length !== 1) fail('CLEANSTACK');
  if (!castToBool(result.stack[0]!)) fail('EVAL_FALSE');
}
function taproot(
  witness: Stack, program: Uint8Array, flags: number, checker: SignatureChecker, trace?: Trace,
) {
  if (!(flags & FLAGS.TAPROOT)) return;
  if (!witness.length) fail('WITNESS_PROGRAM_WITNESS_EMPTY');
  const annex = witness.length >= 2 && witness.at(-1)![0] === 80 ? witness.at(-1) : undefined;
  const stack = annex ? witness.slice(0, -1) : witness;
  const exec: ExecutionData = annex ? { annex } : {};
  if (stack.length === 1) return checker.checkSchnorr(stack[0]!, program, exec);
  const script = stack.at(-2)!; const control = stack.at(-1)!;
  if (control.length < 33 || control.length > 4129 || (control.length - 33) % 32) {
    fail('TAPROOT_WRONG_CONTROL_SIZE');
  }
  let commitment: ReturnType<typeof checkTaprootCommitment>;
  try { commitment = checkTaprootCommitment(program, script, control); }
  catch { return fail('WITNESS_PROGRAM_MISMATCH'); }
  if (commitment.leafVersion !== 192) {
    if (flags & FLAGS.DISCOURAGE_UPGRADABLE_TAPROOT_VERSION) fail('DISCOURAGE_UPGRADABLE_TAPROOT_VERSION');
    return;
  }
  const size = writeCompactSize(BigInt(witness.length)).length + witness.reduce((n, item) =>
    n + item.length + writeCompactSize(BigInt(item.length)).length, 0);
  executeWitness(stack.slice(0, -2), script, flags, checker, 'TAPSCRIPT',
    { ...exec, leafHash: commitment.leafHash, validationWeight: size + 50 }, trace);
}
export function verifyWitness(
  witness: Stack, version: number, program: Uint8Array, flags: number,
  checker: SignatureChecker, p2sh: boolean, trace?: Trace,
): void {
  if (version === 0) {
    if (program.length === 32) {
      if (!witness.length) fail('WITNESS_PROGRAM_WITNESS_EMPTY');
      const script = witness.at(-1)!;
      if (!sameBytes(sha256(script), program)) fail('WITNESS_PROGRAM_MISMATCH');
      return executeWitness(witness.slice(0, -1), script, flags, checker, 'WITNESS_V0', {}, trace);
    }
    if (program.length === 20) {
      if (witness.length !== 2) fail('WITNESS_PROGRAM_MISMATCH');
      const script = concat(new Uint8Array([118, 169, 20]), program, new Uint8Array([136, 172]));
      return executeWitness(witness, script, flags, checker, 'WITNESS_V0', {}, trace);
    }
    return fail('WITNESS_PROGRAM_WRONG_LENGTH');
  }
  if (version === 1 && program.length === 32 && !p2sh) {
    return taproot(witness, program, flags, checker, trace);
  }
  // Pay-to-anchor is an explicit anyone-can-spend exception, including under relay flags.
  if (version === 1 && sameBytes(program, new Uint8Array([78, 115])) && !p2sh) return;
  if (flags & FLAGS.DISCOURAGE_UPGRADABLE_WITNESS_PROGRAM) fail('DISCOURAGE_UPGRADABLE_WITNESS_PROGRAM');
}
