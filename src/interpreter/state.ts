import type { ExecutionData, SignatureChecker, SigVersion } from './checker.js';
import { fail } from './errors.js';

export type Stack = readonly Uint8Array[];
export type EvalState = Readonly<{
  stack: Stack; alt: Stack; conditions: readonly boolean[]; opCount: number; codeStart: number;
  exec: ExecutionData;
}>;
export type EvalContext = Readonly<{
  script: Uint8Array; flags: number; checker: SignatureChecker; version: SigVersion;
}>;
export function need(stack: Stack, count: number): void {
  if (stack.length < count) fail('INVALID_STACK_OPERATION');
}
export function ownStack(stack: Stack): Stack { return Object.freeze(stack.map(b => b.slice())); }
export const boolBytes = (value: boolean): Uint8Array => new Uint8Array(value ? [1] : []);
