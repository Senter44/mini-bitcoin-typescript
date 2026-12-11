// Bit positions and flag sets translated from Core interpreter.h and policy/policy.h.
export const FLAG_NAMES = Object.freeze([
  'P2SH', 'STRICTENC', 'DERSIG', 'LOW_S', 'SIGPUSHONLY', 'MINIMALDATA', 'NULLDUMMY',
  'DISCOURAGE_UPGRADABLE_NOPS', 'CLEANSTACK', 'MINIMALIF', 'NULLFAIL', 'CHECKLOCKTIMEVERIFY',
  'CHECKSEQUENCEVERIFY', 'WITNESS', 'DISCOURAGE_UPGRADABLE_WITNESS_PROGRAM', 'WITNESS_PUBKEYTYPE',
  'CONST_SCRIPTCODE', 'TAPROOT', 'DISCOURAGE_UPGRADABLE_PUBKEYTYPE', 'DISCOURAGE_OP_SUCCESS',
  'DISCOURAGE_UPGRADABLE_TAPROOT_VERSION',
] as const);
export type FlagName = typeof FLAG_NAMES[number];
export const FLAGS = Object.freeze(Object.fromEntries(FLAG_NAMES.map((name, i) => [name, 1 << i])) as
  Record<FlagName, number>);
export function parseFlags(text: string): number {
  if (!text || text === 'NONE') return 0;
  return text.split(',').reduce((bits, name) => {
    if (!Object.hasOwn(FLAGS, name)) throw new Error(`Unknown script flag: ${name}`);
    return bits | FLAGS[name as FlagName];
  }, 0);
}
export const CONSENSUS_FLAGS = parseFlags(
  'P2SH,DERSIG,NULLDUMMY,CHECKLOCKTIMEVERIFY,CHECKSEQUENCEVERIFY,WITNESS,TAPROOT');
export const POLICY_FLAGS = parseFlags('STRICTENC,MINIMALDATA,DISCOURAGE_UPGRADABLE_NOPS,CLEANSTACK,'
  + 'MINIMALIF,NULLFAIL,LOW_S,DISCOURAGE_UPGRADABLE_WITNESS_PROGRAM,WITNESS_PUBKEYTYPE,CONST_SCRIPTCODE,'
  + 'DISCOURAGE_UPGRADABLE_TAPROOT_VERSION,DISCOURAGE_OP_SUCCESS,DISCOURAGE_UPGRADABLE_PUBKEYTYPE');
export function blockFlags(witnessActive = true): number {
  // NULLDUMMY became consensus with SegWit (BIP 147).
  return witnessActive ? CONSENSUS_FLAGS
    : CONSENSUS_FLAGS & ~(FLAGS.WITNESS | FLAGS.TAPROOT | FLAGS.NULLDUMMY);
}
export function relayFlags(witnessActive = true): number {
  return blockFlags(witnessActive) | (witnessActive ? POLICY_FLAGS : POLICY_FLAGS & ~FLAGS.CLEANSTACK);
}
