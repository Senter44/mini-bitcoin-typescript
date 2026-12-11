import './timelocks.css';
import { timelockSteps } from '../../src/index.js';
import type { TimelockStep } from '../../src/index.js';
import { el, section, dataRow, liveSummary } from './dom.js';

function queue(step: TimelockStep): HTMLElement {
  const pending = step.queue.filter(p => p.status === 'pending');
  const total = Math.max(3000, 904 + pending.reduce((n, p) => n + p.weight, 0));
  const bars = pending.map(p => el('span', { class: p.name.startsWith('Alice') ? 'alice' : 'crowd',
    style: `width:${p.weight / total * 100}%`, title: `${p.name}: ${p.weight} WU` }));
  return el('div', { class: 'timelock-queue' },
    el('h4', {}, step.phase === 'stuck' ? 'Queue before block 102' : `Queue at tip ${step.height}`),
    el('p', {}, 'Sorted by fee per weight. Line: 3,000 WU including 904 WU header and coinbase.'),
    el('div', { class: 'timelock-capacity', 'aria-hidden': 'true' },
      el('span', { class: 'overhead', style: `width:${904 / total * 100}%` }), ...bars,
      el('span', { class: 'cap-line', style: `left:${3000 / total * 100}%` })),
    ...step.queue.map(p => el('div', { class: `timelock-payment ${p.status}` },
      el('strong', {}, `${p.name} — ${p.status}`),
      el('p', {}, `${p.vsize} vB · ${p.weight} WU · ${p.fee} sat · ${p.rate} sat/vB`),
      dataRow('txid', p.txid))),
    ...(pending.length ? [] : [el('p', {}, 'No pending payments.')]));
}

function timeline(step: TimelockStep): HTMLElement {
  const marks = new Map([[107, 'Height lock'], [108, 'P first allowed'], [115, 'Q first allowed'],
    [116, 'Vault confirms'], [122, 'Backup first allowed'], [125, 'Heir lock'], [126, 'Heir first allowed']]);
  return el('div', {}, el('h4', {}, 'Timeline: last forbidden → first allowed'),
    el('ol', { class: 'timelock-ruler', 'aria-label': 'Block heights 101 through 126' },
      ...Array.from({ length: 26 }, (_, i) => {
        const h = 101 + i;
        return el('li', { class: h <= step.height ? 'mined' : 'future' },
          el('strong', {}, String(h)),
          el('span', {}, marks.get(h) ?? (h <= step.height ? 'mined' : 'waiting')));
      })),
    el('p', {}, `Lock 107 → block 108. Date T = 1,767,290,400 (${utc(1767290400)}) → block 115.`),
    el('p', {}, 'Vault 116 → backup block 122. Heir lock 125 → block 126.'),
    el('p', {}, `Parent median time now: ${step.mtp.toLocaleString('en-US')} (${utc(step.mtp)}).`
      + ' A date lock T passes only when T is below it.'));
}

/** Unix seconds as a readable UTC time, e.g. 2026-01-01 18:00 UTC. */
function utc(seconds: number): string {
  return `${new Date(seconds * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

function vault(step: TimelockStep): HTMLElement {
  return el('div', { class: 'timelock-vault' }, el('h4', {}, 'Savings vault: three ways to spend'),
    dataRow('Vault address', step.vault.address),
    el('div', { class: 'timelock-paths' },
      el('p', { class: 'owner' }, 'Alice: key path, any time.'),
      el('p', { class: 'backup' }, 'Backup: six confirmations, from block 122. CSV leaf: 37 bytes.'),
      el('p', { class: 'heir' }, 'Heir: after block 125, from block 126. CLTV leaf: 38 bytes.')));
}

function view(step: TimelockStep): HTMLElement {
  return el('div', {}, el('h3', {}, step.summary),
    el('p', {}, `Tip ${step.beforeHeight} → ${step.height}.`), queue(step), timeline(step), vault(step),
    el('h4', {}, 'Payments and blocks'),
    ...step.payments.map(p => el('div', { class: 'timelock-payment' },
      el('p', {}, `${p.name}: ${p.vsize} vB · fee ${p.fee} sat · ${p.rate} sat/vB`),
      dataRow('txid', p.txid))),
    ...(step.phase === 'setup' ? [el('p', {}, 'Blocks 1–100: miner coinbase only.')] : []),
    ...step.blocks.filter(b => b.height >= 101).map(b =>
      el('p', {}, `Block ${b.height}: ${b.contents.join(', ')} · ${b.weight} WU`)),
    el('h4', {}, 'Tries on disposable snapshots'),
    el('ul', { class: 'timelock-tries' }, ...step.tries.map(t => el('li', {},
      el('strong', {}, `${t.ok ? '✓' : '✗'} ${t.label} — tip ${t.height}`),
      el('p', {}, `${t.code}: ${t.reason}`), ...(t.detail ? [el('p', {}, t.detail)] : [])))),
    el('p', { class: 'muted' },
      'Limits: confirmed inputs, simple Taproot leaves, one sat/vB relay; no CPFP or packages.'));
}

type UI = Readonly<{
  start: HTMLButtonElement; back: HTMLButtonElement; next: HTMLButtonElement; body: HTMLElement;
  status: HTMLElement; progress: HTMLProgressElement; progressText: HTMLElement;
}>;

function setup(ui: UI, done: (steps: TimelockStep[]) => void): void {
  const generator = timelockSteps();
  const steps: TimelockStep[] = [];
  const advance = (): void => {
    try {
      const pulled = generator.next();
      if (pulled.done) { done(steps); return; }
      const step = pulled.value;
      ui.progress.value = step.height;
      ui.progressText.textContent = `Block ${step.height} / 126`;
      if (step.milestone) {
        steps.push(step); ui.body.replaceChildren(view(step));
        ui.status.textContent = step.summary;
      }
      // Progress is visual only: the live region changes on story steps, never every mining frame.
      requestAnimationFrame(advance);
    } catch (error) {
      ui.status.textContent = error instanceof Error ? error.message : 'Setup could not finish.';
      ui.start.disabled = false; ui.progress.hidden = true;
    }
  };
  requestAnimationFrame(advance);
}

function controller(ui: UI): void {
  let steps: TimelockStep[] = []; let position = 0;
  const show = (): void => {
    const step = steps[position]!;
    ui.body.replaceChildren(view(step));
    ui.back.disabled = position === 0; ui.next.disabled = position === steps.length - 1;
    ui.status.textContent = `${position + 1}/${steps.length}: ${step.summary}`;
  };
  ui.back.addEventListener('click', () => { position--; show(); });
  ui.next.addEventListener('click', () => { position++; show(); });
  ui.start.addEventListener('click', () => {
    ui.start.disabled = ui.back.disabled = ui.next.disabled = true;
    ui.progress.hidden = false; ui.progress.value = 0;
    setup(ui, result => {
      steps = result; position = 0; ui.start.disabled = false; ui.progress.hidden = true;
      ui.progressText.textContent = '126 blocks checked.';
      show(); ui.status.textContent = `Setup complete. ${steps.length} steps ready.`;
    });
  });
}

export function timelocksSection(): HTMLElement {
  const ui: UI = { start: el('button', { type: 'button' }, 'Start'),
    back: el('button', { type: 'button', class: 'secondary' }, 'Back'),
    next: el('button', { type: 'button', class: 'secondary' }, 'Next'),
    body: el('div', {}, 'Ready: a stuck payment, a fee bump, and a savings vault.'), status: liveSummary(),
    progressText: el('p'),
    progress: el('progress', { max: '126', value: '0', 'aria-label': 'Time lock setup block height' }) };
  ui.back.disabled = ui.next.disabled = true; ui.progress.hidden = true;
  controller(ui);
  return section('timelocks', '11', 'Fee bumps and time locks',
    'Pay more to move sooner, or choose when a coin becomes spendable.',
    el('div', { class: 'card' }, el('div', { class: 'actions' }, ui.start, ui.back, ui.next),
      ui.progress, ui.progressText, ui.status, ui.body));
}
