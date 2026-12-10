import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';

it('keeps new production files under 400 lines and functions under 50 lines', () => {
  const files = readdirSync(new URL('../src/sim/', import.meta.url))
    .filter(f => f.endsWith('.ts')).map(f => `src/sim/${f}`);
  files.push('scripts/journey.ts', 'playground/ui/journey.ts');
  const violations: string[] = [];
  for (const file of files) {
    const text = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    expect(text.split('\n').length, file).toBeLessThan(400);
    const lines = text.split('\n');
    // These files keep top-level function closing braces at column zero.
    lines.forEach((line, start) => {
      if (!/^(export )?function\b/u.test(line) || /\{.*\}\s*$/u.test(line)) return;
      const end = lines.findIndex((candidate, i) => i > start && /^\}/u.test(candidate));
      if (end - start + 1 >= 50) violations.push(`${file}:${start + 1}: ${end - start + 1} function lines`);
    });
    if (file.startsWith('src/')) {
      expect(text).not.toMatch(/\bconsole\s*\./u);
      expect(text).not.toMatch(/:\s*any\b/u);
      expect(text).not.toMatch(/from ['"](?:node:crypto|.*hashes\/)/u);
    }
  }
  expect(violations).toEqual([]);
});
