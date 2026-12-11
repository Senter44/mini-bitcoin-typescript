import './taproot.css';
import { taprootSteps } from '../../src/index.js';
import type { TaprootStep, TaprootSpend, TaprootReveal } from '../../src/index.js';
import { el, section, dataRow, liveSummary } from './dom.js';

function picture(step: TaprootStep, reveal?: TaprootReveal): HTMLElement {
  const state = (value: string | undefined) => value ?? 'private plan';
  const leaf = (name: string, index: number, visibility: string | undefined) =>
    el('div', { class: `taproot-leaf ${visibility === 'shown' ? 'shown' : ''}` },
      el('strong', {}, `${name} — ${state(visibility)}`),
      el('p', {}, `${step.tree.scriptBytes[index]}-byte script; ${step.tree.controlBytes[index]}-byte proof`),
      dataRow('Leaf hash', step.tree.leafHashes[index]!));
  return el('div', { class: 'taproot-picture', 'aria-label': 'Taproot address and disclosure picture' },
    el('h4', {}, 'One address, three paths'),
    dataRow(`Alice internal key — ${state(reveal?.internalKey)}`, step.keys[0]!.x),
    dataRow('+ tree tweak', step.tweak), dataRow('→ output key (public)', step.outputKey),
    dataRow('→ regtest address (public)', step.address),
    dataRow('Tree root (private plan)', step.tree.root),
    el('div', { class: 'taproot-leaves' }, leaf('Leaf A: backup key', 0, reveal?.backup),
      leaf('Leaf B: Carol + Dave', 1, reveal?.twoKeys)),
    el('p', {}, reveal?.explanation ?? 'This diagram shows the private plan, before anything is spent.'));
}

function spendCard(spend: TaprootSpend, inspect: () => void): HTMLElement {
  const button = el('button', { type: 'button', class: 'secondary' }, `Inspect ${spend.name}`);
  button.addEventListener('click', inspect);
  const labels = spend.name === 'key-path' ? ['signature'] : spend.name === 'backup-leaf'
    ? ['backup signature', 'backup script', 'control block']
    : ['Dave signature', 'Carol signature', 'two-key script', 'control block'];
  return el('article', { class: 'taproot-spend' }, el('h4', {}, `✓ ${spend.name}`),
    el('ul', {}, ...spend.witness.map((size, i) => el('li', {}, `${labels[i]}: ${size} bytes`))),
    el('p', {}, `${spend.vsize} vB · ${spend.weight} WU · fee ${spend.fee} sat · block ${spend.height}`),
    dataRow('txid', spend.txid), dataRow('Block hash', spend.blockHash),
    el('p', {}, spend.reveal.explanation), button);
}

function sizeBars(step: TaprootStep): HTMLElement {
  const rows = [{ name: 'P2WPKH', vsize: step.comparison!.vsize }, ...step.spends];
  return el('div', {}, el('h4', {}, 'Size comparison'),
    ...rows.map(row => el('div', { class: 'taproot-size' },
      el('span', {}, `${row.name}: ${row.vsize} vB`),
      el('div', { class: 'taproot-track', 'aria-hidden': 'true' },
        el('span', { style: `width:${row.vsize / 150 * 100}%` })))),
    el('p', {}, 'Key path is smallest and most private. Leaves cost more, only when you use them.'),
    el('p', {}, 'This two-key leaf is not cheaper than P2WSH multisig. ' +
      'MuSig2 key combining is not built here.'));
}

function checks(step: TaprootStep): HTMLElement {
  return el('div', {}, el('h4', {}, 'Try the rules on the block 101 snapshot'),
    el('div', { class: 'taproot-checks' }, ...step.checks.map((check, i) => {
      const id = `taproot-check-${i}`;
      const answer = el('p', { id }, `✗ ${check.code}: ${check.reason}`);
      answer.hidden = true;
      const button = el('button', { type: 'button', class: 'secondary',
        'aria-expanded': 'false', 'aria-controls': id }, check.name);
      button.addEventListener('click', () => {
        answer.hidden = !answer.hidden;
        button.setAttribute('aria-expanded', String(!answer.hidden));
      });
      return el('div', {}, button, answer);
    })));
}

function stepView(step: TaprootStep): HTMLElement {
  const diagram = el('div', {}, picture(step, step.spends.at(-1)?.reveal));
  const body = el('div', {}, el('h3', {}, step.summary), diagram);
  if (step.id === 'keys') {
    body.append(...step.keys.map(k => dataRow(`${k.name} (${k.y} y)`, k.x)));
  }
  if (step.funding) body.append(el('p', {}, `Funding: three 100,000,000-sat coins. ` +
    `${step.funding.vsize} vB; ${step.funding.fee} sat fee; ${step.funding.change} sat change.`));
  body.append(el('div', { class: 'taproot-spends' }, ...step.spends.map(spend => spendCard(spend, () => {
    diagram.replaceChildren(picture(step, spend.reveal));
  }))));
  if (step.comparison) body.append(sizeBars(step));
  if (step.id === 'checks') body.append(checks(step));
  return body;
}

type UI = Readonly<{
  start: HTMLButtonElement; back: HTMLButtonElement; next: HTMLButtonElement;
  progress: HTMLProgressElement; status: HTMLElement; body: HTMLElement; progressText: HTMLElement;
}>;

function runSetup(ui: UI, done: (steps: TaprootStep[]) => void): void {
  const generator = taprootSteps();
  const steps: TaprootStep[] = [];
  let phase = '';
  const advance = (): void => {
    try {
      const pulled = generator.next();
      if (pulled.done) { done(steps); return; }
      const step = pulled.value;
      if (step.milestone) steps.push(step);
      ui.progress.value = step.height;
      ui.progressText.textContent = `Block ${step.height} / 104`;
      // Only phase changes and completion reach the live region, never per-block progress.
      if (phase !== step.phase) { phase = step.phase; ui.status.textContent = step.summary; }
      if (step.milestone) ui.body.replaceChildren(stepView(step));
      requestAnimationFrame(advance);
    } catch (error) {
      ui.status.textContent = error instanceof Error ? error.message : 'Setup could not finish.';
      ui.start.disabled = false; ui.progress.hidden = true;
    }
  };
  requestAnimationFrame(advance);
}

function controller(ui: UI): void {
  let steps: TaprootStep[] = [];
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
      ui.start.disabled = false; ui.progress.hidden = true;
      ui.progressText.textContent = '104 blocks checked.';
      show(); ui.status.textContent = `Setup complete. ${steps.length} steps ready. ${steps[0]!.summary}`;
    });
  });
}

export function taprootSection(): HTMLElement {
  const ui: UI = { start: el('button', { type: 'button' }, 'Start'),
    back: el('button', { type: 'button', class: 'secondary' }, 'Back'),
    next: el('button', { type: 'button', class: 'secondary' }, 'Next'),
    status: liveSummary(), body: el('div', {}, 'Ready: one address, three ways to spend.'),
    progressText: el('p'),
    progress: el('progress', { max: '104', value: '0', 'aria-label': 'Taproot setup block height' }) };
  ui.back.disabled = ui.next.disabled = true; ui.progress.hidden = true;
  controller(ui);
  return section('taproot', '10', 'Taproot', 'Schnorr signatures and backup plans inside one address.',
    el('div', { class: 'card' }, el('div', { class: 'actions' }, ui.start, ui.back, ui.next),
      ui.progress, ui.progressText, ui.status, ui.body));
}
