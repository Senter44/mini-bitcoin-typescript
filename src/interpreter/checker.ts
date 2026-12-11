import { verify } from '../ecdsa.js';
import { schnorrVerify } from '../schnorr.js';
import { legacySighash, segwitSighash, taprootSighash } from '../sighash.js';
import type { TaprootSigOptions } from '../sighash.js';
import { checkLockTimeVerify, checkSequenceVerify } from '../timelock.js';
import type { Transaction, TxOutput } from '../transaction.js';
import { laxPoint, parseDerLax } from './encoding.js';
import { fail } from './errors.js';

export type SigVersion = 'BASE' | 'WITNESS_V0' | 'TAPSCRIPT';
export type ExecutionData = TaprootSigOptions & Readonly<{ validationWeight?: number }>;
export interface SignatureChecker {
  readonly checkECDSA: (sig: Uint8Array, key: Uint8Array, code: Uint8Array, version: SigVersion) => boolean;
  readonly checkSchnorr: (sig: Uint8Array, key: Uint8Array, exec: ExecutionData) => void;
  readonly checkLockTime: (n: bigint) => boolean;
  readonly checkSequence: (n: bigint) => boolean;
}
export const rejectingChecker: SignatureChecker = Object.freeze({
  checkECDSA: () => false, checkSchnorr: () => fail('SCHNORR_SIG'),
  checkLockTime: () => false, checkSequence: () => false,
});
function schnorr(
  tx: Transaction, index: number, spent: readonly TxOutput[], sig: Uint8Array,
  key: Uint8Array, exec: ExecutionData,
): void {
  if (sig.length !== 64 && sig.length !== 65) fail('SCHNORR_SIG_SIZE');
  const type = sig.length === 64 ? 0 : sig[64]!;
  if (sig.length === 65 && type === 0) fail('SCHNORR_SIG_HASHTYPE');
  let digest: Uint8Array;
  try { digest = taprootSighash(tx, index, spent, type, exec); }
  catch { return fail('SCHNORR_SIG_HASHTYPE'); }
  if (!schnorrVerify(sig.slice(0, 64), digest, key)) fail('SCHNORR_SIG');
}
export function transactionChecker(
  tx: Transaction, index: number, amount: bigint, spentOutputs: readonly TxOutput[] = [],
): SignatureChecker {
  return Object.freeze({
    checkECDSA(sig: Uint8Array, key: Uint8Array, code: Uint8Array, version: SigVersion): boolean {
      try {
        if (!sig.length) return false;
        const parsed = parseDerLax(sig.slice(0, -1));
        if (!parsed) return false;
        const digest = version === 'BASE' ? legacySighash(tx, index, code, sig.at(-1)!)
          : segwitSighash(tx, index, code, amount, sig.at(-1)!);
        return verify(parsed, digest, laxPoint(key));
      } catch { return false; }
    },
    checkSchnorr: (sig: Uint8Array, key: Uint8Array, exec: ExecutionData) =>
      schnorr(tx, index, spentOutputs, sig, key, exec),
    checkLockTime(n: bigint): boolean {
      try { checkLockTimeVerify(n, tx, index); return true; } catch { return false; }
    },
    checkSequence(n: bigint): boolean {
      try { checkSequenceVerify(n, tx, index); return true; } catch { return false; }
    },
  });
}
