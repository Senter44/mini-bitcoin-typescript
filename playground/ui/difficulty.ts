import './difficulty.css';
import { difficultySteps } from '../../src/index.js';
import type { DifficultyStep, DifficultyPeriod } from '../../src/index.js';
import { el, section, dataRow, liveSummary } from './dom.js';

function bar(label: string, minutes: number | null, kind: string): HTMLElement {
  const width = minutes === null ? 0 : Math.max(0, Math.min(60, minutes)) / 60 * 100;
  const text = minutes === null ? 'pending' : `${minutes.toFixed(2)} min`;
  return el('div', { class: 'difficulty-bar-row' }, el('span', {}, `${label}: ${text}`),
    el('div', { class: 'difficulty-track', 'aria-hidden': 'true' },
      el('span', { class: `difficulty-fill ${kind}`, style: `width:${width}%` }),
      el('span', { class: 'difficulty-ten' })));
}

function periodRow(row: DifficultyPeriod): HTMLElement {
  const difficulty = row.difficulty === null ? 'pending' : `×${row.difficulty.toFixed(2)}`;
  return el('li', {}, el('p', {}, `Blocks ${row.first}–${row.last} · ${row.count}/16 found · ` +
    `${row.hashrate} tries/600 s · difficulty ${difficulty}`),
  bar('Real clock', row.realMinutes, 'real'), bar('Header time', row.headerMinutes, 'header'));
}

function checkButtons(step: DifficultyStep): HTMLElement {
  const result = liveSummary();
  const visible = el('p');
  const buttons = step.checks.map(check => {
    const button = el('button', { type: 'button', class: 'secondary' }, check.name);
    button.addEventListener('click', () => {
      visible.textContent = `${check.ok ? '✓' : '✗'} ${check.code}`;
      result.textContent = `${check.name}: ${check.code}`;
    });
    return button;
  });
  return el('div', {}, el('h4', {}, 'Try the rules at block 32'),
    el('div', { class: 'actions difficulty-checks' }, ...buttons), visible, result);
}

function stepView(step: DifficultyStep): HTMLElement {
  const body = el('div', {}, el('h3', {}, step.summary),
    el('p', {}, 'First-to-last averages within each period. Line: 10 minutes; bars stop at 60.'),
    el('ol', { class: 'difficulty-chart', 'aria-label': 'Difficulty periods zero through eight' },
      ...step.periods.map(periodRow)));
  if (step.block) {
    const b = step.block;
    body.append(el('h4', {}, `Block ${b.height}: two clocks`),
      dataRow('Real clock (UTC)', new Date(b.clock * 1000).toISOString()),
      dataRow('Header time (UTC)', new Date(b.time * 1000).toISOString()),
      dataRow('Real minus header', `${b.clock - b.time} seconds`));
  }
  for (const n of step.nodes) {
    body.append(el('p', { class: `seal ${n.ok ? 'valid' : 'invalid'}` },
      `${n.name} ${n.ok ? '✓' : '✗'} · ${n.rules} · tip ${n.height} · ×${n.difficulty.toFixed(2)}`),
    dataRow(`${n.name} result`, n.code));
  }
  if (step.checks.length) body.append(checkButtons(step));
  return body;
}

type UI = Readonly<{
  start: HTMLButtonElement; back: HTMLButtonElement; next: HTMLButtonElement;
  status: HTMLElement; body: HTMLElement; progress: HTMLProgressElement;
}>;

function runSetup(ui: UI, done: (steps: DifficultyStep[]) => void): void {
  const generator = difficultySteps();
  const steps: DifficultyStep[] = [];
  let phase = '';
  const advance = (): void => {
    try {
      const pulled = generator.next();
      if (pulled.done) { done(steps); return; }
      const step = pulled.value;
      if (step.milestone) steps.push(step);
      ui.progress.value = step.nodes[0]!.height;
      // Announce phase changes and completion only, never individual mining frames.
      if (step.phase !== phase) { phase = step.phase; ui.status.textContent = step.summary; }
      ui.body.replaceChildren(stepView(step));
      requestAnimationFrame(advance);
    } catch (error) {
      ui.status.textContent = error instanceof Error ? error.message : 'Setup could not finish.';
      ui.start.disabled = false; ui.progress.hidden = true;
    }
  };
  requestAnimationFrame(advance);
}

function controller(ui: UI): void {
  let steps: DifficultyStep[] = [];
  let position = 0;
  const show = (): void => {
    const step = steps[position]!;
    ui.body.replaceChildren(stepView(step));
    ui.back.disabled = position === 0;
    ui.next.disabled = position === steps.length - 1;
    ui.status.textContent = `${position + 1}/${steps.length}: ${step.summary}`;
  };
  ui.back.addEventListener('click', () => { position--; show(); });
  ui.next.addEventListener('click', () => { position++; show(); });
  ui.start.addEventListener('click', () => {
    ui.start.disabled = ui.back.disabled = ui.next.disabled = true;
    ui.progress.hidden = false; ui.progress.value = 0;
    runSetup(ui, result => {
      steps = result; position = 0;
      ui.progress.hidden = true; ui.start.disabled = false;
      show();
      ui.status.textContent = `Setup complete. ${steps.length} steps ready. ${steps[0]!.summary}`;
    });
  });
}

export function difficultySection(): HTMLElement {
  const ui: UI = { start: el('button', { type: 'button' }, 'Start'),
    back: el('button', { type: 'button', class: 'secondary' }, 'Back'),
    next: el('button', { type: 'button', class: 'secondary' }, 'Next'),
    status: liveSummary(), body: el('div', {}, 'Ready: miners join, leave, then warp time.'),
    progress: el('progress', { max: '144', value: '0', 'aria-label': 'Difficulty setup block height' }) };
  ui.back.disabled = ui.next.disabled = true; ui.progress.hidden = true;
  controller(ui);
  return section('difficulty', '09', 'Keep ten minutes', 'Toy difficulty, real target and timestamp rules.',
    el('div', { class: 'card' }, el('div', { class: 'actions' }, ui.start, ui.back, ui.next),
      ui.progress, ui.status, ui.body));
}
