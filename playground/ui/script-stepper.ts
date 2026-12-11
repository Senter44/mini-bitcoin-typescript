import { bytesToHex, hexToBytes } from '../../src/bytes.js';
import { formatAsm } from '../../src/interpreter/asm.js';
import { scriptErrorText } from '../../src/interpreter/errors.js';
import { readOp } from '../../src/interpreter/opcodes.js';
import type { HtlcSample } from '../../src/sim/htlc-trace.js';
import { stepName } from '../lib/script-text.js';
import { el, liveSummary } from './dom.js';

function scriptView(sample: HtlcSample, position: number): HTMLElement {
  const script = hexToBytes(sample.script);
  const tokens = sample.trace.map((step, i) => {
    let token: string;
    try { token = formatAsm(script.slice(step.position, readOp(script, step.position).next)); }
    catch { token = '[error]'; }
    return el('span', { class: i === position ? 'script-current' : '',
      ...(i === position ? { 'aria-current': 'step' } : {}) },
    `${i === position ? '▶ ' : ''}${token}${step.skipped ? ' [skipped branch]' : ''} `);
  });
  return el('p', { class: 'script-assembly', 'aria-label': 'Script instructions' }, ...tokens);
}
function frame(sample: HtlcSample, position: number): HTMLElement {
  const step = sample.trace[position];
  const stack = step ? step.stack.map(bytesToHex) : sample.witness.slice(0, -1);
  const error = step?.error ?? (position === sample.trace.length - 1 && !sample.result.ok
    ? sample.result.error : undefined);
  return el('div', {}, scriptView(sample, position),
    el('p', {}, step ? `${position + 1}/${sample.trace.length}: ${stepName(step.opcode)}`
      : 'Before execution'),
    el('h5', {}, 'Stack — top first'),
    el('ol', { class: 'script-stack' }, ...[...stack].reverse().map(item => el('li', {}, item || '(empty)'))),
    el('p', {}, `Alt stack: ${step?.altStack.map(bytesToHex).reverse().join(', ') || '(empty)'}`),
    el('p', { class: error ? 'warning' : 'muted' }, error ? scriptErrorText(error)
      : position === sample.trace.length - 1 ? 'Script passed.' : 'Ready for the next opcode.'));
}
export function scriptStepper(samples: readonly HtlcSample[]): HTMLElement {
  const picker = el('select', { 'aria-label': 'Choose an HTLC spend to step through' },
    ...samples.map((s, i) => el('option', { value: String(i) }, s.name)));
  const back = el('button', { type: 'button' }, 'Back');
  const step = el('button', { type: 'button' }, 'Step');
  const run = el('button', { type: 'button' }, 'Run');
  const reset = el('button', { type: 'button' }, 'Reset');
  const body = el('div'); const live = liveSummary();
  let selected = 0; let position = -1; let generation = 0;
  const show = (announce = true): void => {
    const sample = samples[selected]!; const current = sample.trace[position];
    body.replaceChildren(frame(sample, position));
    back.disabled = position < 0; step.disabled = run.disabled = position >= sample.trace.length - 1;
    if (announce) live.textContent = current
      ? `${stepName(current.opcode)}${current.skipped ? ', skipped branch' : ''}; `
        + `stack ${current.stack.length}.`
      : 'Reset to before execution.';
  };
  const move = (delta: number): void => { generation++; position += delta; show(); };
  picker.addEventListener('change', () => {
    selected = Number(picker.value); position = -1; generation++; show();
  });
  back.addEventListener('click', () => move(-1)); step.addEventListener('click', () => move(1));
  reset.addEventListener('click', () => { position = -1; generation++; show(); });
  run.addEventListener('click', () => {
    const active = ++generation;
    const advance = (): void => {
      if (active !== generation || !body.isConnected
        || position >= samples[selected]!.trace.length - 1) return;
      position++; show(); requestAnimationFrame(advance);
    };
    requestAnimationFrame(advance);
  });
  show(false);
  return el('div', { class: 'script-stepper' }, el('h4', {}, 'Script stepper'), picker,
    el('p', {}, 'Script checks only. The node separately checks finality, spent coins and conflicts.'),
    el('div', { class: 'actions' }, back, step, run, reset), live, body);
}
