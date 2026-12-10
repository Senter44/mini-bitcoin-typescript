import './upgrade.css';
import { upgradeSteps } from '../../src/index.js';
import type { UpgradeStep, UpgradeNode, VotePeriod } from '../../src/index.js';
import { el, section, dataRow, liveSummary } from './dom.js';

function voteRow(row: VotePeriod): HTMLElement {
  const cells = Array.from({ length: 16 }, (_, i) => {
    const cell = row.cells[i];
    const who = !cell ? '·' : cell.miner === 'genesis' ? 'G' : cell.miner === 'one' ? '1' : '2';
    const label = !cell ? `Block ${row.period * 16 + i}: not mined`
      : `Block ${cell.height}: ${cell.miner}, ${cell.signals ? 'signals' : 'no signal'}`;
    return el('span', { class: cell?.signals ? 'vote-cell voting' : 'vote-cell', title: label,
      'aria-label': label }, who);
  });
  return el('div', { class: 'vote-row' },
    el('span', {}, `${row.period * 16}–${row.period * 16 + 15}`),
    el('div', { class: 'vote-cells' }, ...cells,
      el('span', { class: 'vote-threshold', 'aria-hidden': 'true' })),
    el('span', {}, `${row.count}/16 · ${row.state ?? '—'}`));
}

function nodeView(node: UpgradeNode, chains: boolean): HTMLElement {
  const rules = node.ruleset === 'legacy' ? 'old rules' : 'new rules';
  const chip = el('p', { class: `seal ${node.ok ? 'valid' : 'invalid'}` },
    `${node.name} ${node.ok ? '✓' : '✗'} · tip ${node.height} · ${rules} · ${node.state ?? '—'}`);
  const result = el('div', { class: 'journey-node' }, chip,
    dataRow('Bob', `${node.bob} sat · ${node.confirmations} ` +
      `confirmation${node.confirmations === 1 ? '' : 's'}`));
  if (!node.ok) result.append(dataRow('Rejected', node.code));
  if (chains) result.append(el('ol',
    { class: 'journey-chain', 'aria-label': `${node.name}: last six blocks` },
    ...node.blocks.map(b => el('li', { title: b.hash }, el('strong', {}, String(b.height)),
      el('code', {}, b.hash.slice(0, 8))))));
  if (node.dropped) result.append(el('p', {},
    `${node.dropped} dropped · ${node.added} added · ${node.returned} returned`));
  return result;
}

function cheatButtons(step: UpgradeStep): HTMLElement {
  const result = liveSummary();
  const buttons = step.cheats.map(cheat => {
    const button = el('button', { type: 'button', class: 'secondary' }, cheat.name);
    button.addEventListener('click', () => { result.textContent = `${cheat.target} ✗ ${cheat.code}`; });
    return button;
  });
  return el('div', {}, el('p', {}, 'Reveal the rejection measured during setup.'),
    el('div', { class: 'actions' }, ...buttons), result);
}

function stepView(step: UpgradeStep): HTMLElement {
  const body = el('div', {}, el('h3', {}, step.summary),
    el('p', {}, 'G = genesis · 1/2 = miner · filled = signals · line = 12 of 16 required'),
    el('div', { class: 'vote-chart', 'aria-label': 'Seven voting periods' }, ...step.periods.map(voteRow)));
  if (step.block) {
    const b = step.block;
    const zeros = b.hash.match(/^0*/u)![0].length;
    body.append(el('h4', {}, `Block ${b.label}`),
      el('code', { class: 'mined-hash' }, el('mark', {}, b.hash.slice(0, zeros)), b.hash.slice(zeros)),
      dataRow('Size', `${b.bytes} bytes with witness · ${b.strippedBytes} without · ${b.weight} WU`));
  }
  if (step.payment) {
    const p = step.payment;
    body.append(dataRow('Same txid on N1 and N3', p.txid), dataRow('N1 wtxid', p.wtxid),
      dataRow('Payment bytes', `N1 ${p.bytes} · N3 ${p.strippedBytes}`),
      dataRow('Fee / change', `${p.fee} sat / ${p.change} sat`));
  }
  for (const event of step.events) body.append(el('p', {},
    `${event.node} ${event.kind === 'tx' ? 'payment' : 'block'} ${event.ok ? '✓' : '✗'} ${event.code}`));
  body.append(...step.nodes.map(n => nodeView(n, step.phase === 'heal' || step.phase === 'split')));
  if (step.cheats.length) body.append(cheatButtons(step));
  return body;
}

type UI = Readonly<{
  start: HTMLButtonElement; back: HTMLButtonElement; next: HTMLButtonElement;
  status: HTMLElement; body: HTMLElement; progress: HTMLProgressElement;
}>;

function runSetup(ui: UI, done: (steps: UpgradeStep[]) => void): void {
  const generator = upgradeSteps();
  const steps: UpgradeStep[] = [];
  let phase = '';
  const advance = (): void => {
    try {
      const pulled = generator.next();
      if (pulled.done) { done(steps); return; }
      const step = pulled.value;
      if (step.milestone) steps.push(step);
      ui.progress.value = step.nodes[0]!.height;
      // Announce only a phase change or completion; never flood the live region every mining frame.
      if (step.phase !== phase) {
        phase = step.phase;
        ui.status.textContent = step.summary;
      }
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
  let steps: UpgradeStep[] = [];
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

export function upgradeSection(): HTMLElement {
  const ui: UI = { start: el('button', { type: 'button' }, 'Start'),
    back: el('button', { type: 'button', class: 'secondary' }, 'Back'),
    next: el('button', { type: 'button', class: 'secondary' }, 'Next'),
    status: liveSummary(), body: el('div', {}, 'Ready: miner votes, soft fork, hard fork.'),
    progress: el('progress', { max: '105', value: '0', 'aria-label': 'Upgrade setup block height' }) };
  ui.back.disabled = ui.next.disabled = true; ui.progress.hidden = true;
  controller(ui);
  return section('upgrade', '08', 'Upgrade the rules', 'Replay miner voting with regtest coins.',
    el('div', { class: 'card' }, el('div', { class: 'actions' }, ui.start, ui.back, ui.next),
      ui.progress, ui.status, ui.body));
}
