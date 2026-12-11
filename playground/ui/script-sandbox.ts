import { parseAsm } from '../../src/interpreter/asm.js';
import { rejectingChecker } from '../../src/interpreter/checker.js';
import type { TraceStep } from '../../src/interpreter/eval.js';
import { scriptErrorText } from '../../src/interpreter/errors.js';
import { blockFlags, relayFlags } from '../../src/interpreter/flags.js';
import { verifyScript } from '../../src/interpreter/verify.js';
import { stackText, stepName, visibleSteps } from '../lib/script-text.js';
import { el, liveSummary } from './dom.js';

export function scriptSandbox(): HTMLElement {
  const unlocking = el('textarea', { id: 'script-unlocking', maxlength: '10000', rows: '2' });
  const locking = el('textarea', { id: 'script-locking', maxlength: '10000', rows: '3' });
  unlocking.value = '2 3'; locking.value = 'ADD 5 EQUAL';
  const rules = el('select', { 'aria-label': 'Sandbox validation rules' },
    el('option', { value: 'block' }, 'Block rules'), el('option', { value: 'relay' }, 'Relay rules'));
  const run = el('button', { type: 'button' }, 'Run sandbox');
  const output = el('div'); const status = liveSummary();
  run.addEventListener('click', () => {
    try {
      if (unlocking.value.length > 10000 || locking.value.length > 10000) {
        throw new Error('Each script is limited to 10,000 characters.');
      }
      const sig = parseAsm(unlocking.value); const pub = parseAsm(locking.value);
      const steps: TraceStep[] = [];
      const result = verifyScript(sig, pub, [], rules.value === 'block' ? blockFlags() : relayFlags(),
        rejectingChecker, s => steps.push(s));
      status.textContent = result.ok ? 'Script passed.' : scriptErrorText(result.error);
      const { shown, hidden } = visibleSteps(steps);
      output.replaceChildren(el('ol', { class: 'script-stack' }, ...shown.map(s => el('li', {},
        `${stepName(s.opcode)}${s.skipped ? ' [skipped branch]' : ''}: `
        + `stack top first ${stackText(s.stack)}`
        + (s.error ? ` — ${scriptErrorText(s.error)}` : '')))),
      ...(hidden ? [el('p', { class: 'muted' },
        `${hidden} more steps not listed; the result above covers them.`)] : []));
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : 'Cannot parse script.';
      output.replaceChildren();
    }
  });
  return el('div', { class: 'script-sandbox' }, el('h4', {}, 'Script sandbox'),
    el('p', {}, "Use Core’s text form: 2 3 ADD, 'hello', or raw 0x51. Maximum 10,000 characters each."),
    el('p', {}, 'No real signatures here: signature checks and lock checks always fail.'),
    el('label', { for: 'script-unlocking' }, 'Unlocking script'), unlocking,
    el('label', { for: 'script-locking' }, 'Locking script'), locking,
    el('div', { class: 'actions' }, rules, run), status, output);
}
