import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(path) : path.endsWith('.ts') ? [path] : [];
  });
}

const files = [
    ...sourceFiles(join(root, 'playground')),
    ...sourceFiles(join(root, 'src/hashes')),
    ...sourceFiles(join(root, 'src/sim')),
    ...sourceFiles(join(root, 'src/interpreter')),
    join(root, 'src/htlc.ts'),
    join(root, 'scripts/htlc.ts'),
    join(root, 'docs/htlc-results.json'),
    join(root, 'THIRD_PARTY_NOTICES.md'),
    join(root, 'playground/ui/htlc.css'),
    ...sourceFiles(join(root, 'test')).filter(file => /[\\/](htlc-|script-)/.test(file)),
    ...sourceFiles(join(root, 'test')).filter(file => /[\\/]sim-/.test(file)),
    join(root, 'scripts/journey.ts'),
    join(root, 'scripts/upgrade.ts'),
    join(root, 'scripts/difficulty.ts'),
    join(root, 'scripts/taproot.ts'),
    join(root, 'scripts/timelocks.ts'),
    join(root, 'src/timelock.ts'),
    join(root, 'playground/ui/timelocks.css'),
    join(root, 'docs/timelock-results.json'),
    ...sourceFiles(join(root, 'test')).filter(file => /[\\/]timelock-/.test(file)),
    join(root, 'playground/ui/taproot.css'),
    join(root, 'docs/taproot-results.json'),
    ...['schnorr', 'taproot', 'verify-taproot', 'sighash'].map(name => join(root, `src/${name}.ts`)),
    ...sourceFiles(join(root, 'test')).filter(file => /[\\/]taproot-/.test(file)),
    join(root, 'playground/ui/difficulty.css'),
    join(root, 'docs/difficulty-results.json'),
    join(root, 'playground/ui/upgrade.css'),
    join(root, 'docs/upgrade-results.json'),
    join(root, 'docs/simulation-results.json'),
    ...['address', 'base58', 'bech32', 'wif'].map(name => join(root, `src/${name}.ts`)),
    ...['address-codecs', 'address-edges', 'address-vectors', 'address-playground'].map(name => {
      return join(root, `test/${name}.test.ts`);
    }),
    join(root, 'test/address-fixtures.ts'),
    join(root, 'test/segwit-fixtures.ts'),
    ...['segwit', 'segwit-errors', 'segwit-templates', 'segwit-playground'].map(name =>
      join(root, `test/${name}.test.ts`)),
    join(root, 'scripts/segwit.ts'),
    join(root, 'scripts/make-playground-segwit.mjs'),
    ...['pure-hashes', 'browser-core', 'playground-lib', 'style'].map(name => {
      return join(root, `test/${name}.test.ts`);
    }),
    join(root, 'playground/styles.css'),
];
it('keeps playground, hash and playground-test lines within 110 characters', () => {
  const violations: string[] = [];
  for (const file of files) {
    readFileSync(file, 'utf8').split(/\r?\n/u).forEach((line, index) => {
      if (line.length > 110) {
        violations.push(`${relative(root, file)}:${index + 1}: ${line.length} characters (maximum 110)`);
      }
    });
  }
  expect(violations, violations.join('\n')).toEqual([]);
});
