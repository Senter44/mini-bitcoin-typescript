import { journeySteps } from '../../src/index.js';
import type { JourneyStep, NodeView, MiningView } from '../../src/index.js';
import { el, section, dataRow, liveSummary } from './dom.js';

function nodeStrip(node: NodeView): HTMLElement {
  return el('div', { class: 'journey-node' },
    el('p', { class: `seal ${node.ok ? 'valid' : 'invalid'}` },
      `${node.name} ${node.ok ? '✓' : '✗'} · tip ${node.height} · mempool ${node.mempool}`),
    el('ol', { class: 'journey-chain', 'aria-label': `${node.name}: last six blocks` },
      ...node.blocks.map(block => el('li', { title: block.hash },
        el('strong', {}, String(block.height)), el('code', {}, block.hash.slice(0, 8))))),
    ...(node.dropped.length ? [el('p', {},
      `${node.dropped.length} dropped · ${node.added.length} added · ` +
      `${node.returned.length} returned`)] : []),
  );
}

function blockView(block: MiningView): HTMLElement {
  const zeros = block.hash.match(/^0*/u)![0].length;
  return el('div', { class: 'scene-panel' }, el('h4', {}, `Block ${block.label}`),
    el('code', { class: 'mined-hash' }, el('mark', {}, block.hash.slice(0, zeros)), block.hash.slice(zeros)),
    dataRow('Nonce / tries / weight', `${block.nonce} / ${block.tries} / ${block.weight} WU`));
}

function cheatsView(step: JourneyStep): HTMLElement {
  const result = el('p', { 'aria-live': 'polite', 'aria-atomic': 'true' });
  const buttons = step.cheats.map(cheat => {
    const button = el('button', { type: 'button', class: 'secondary' }, cheat.name);
    button.addEventListener('click', () => {
      result.textContent = `N1 ✗ ${cheat.code} — ${cheat.reason}`;
    });
    return button;
  });
  return el('div', {}, el('div', { class: 'actions' }, ...buttons), result);
}

function stepView(step: JourneyStep): HTMLElement {
  const payments = step.payments.map(payment => el('div', { class: 'scene-panel' },
    el('h4', {}, payment.name), dataRow('txid', payment.txid),
    dataRow('Fee / vsize / change', `${payment.fee} sat / ${payment.vsize} vB / ${payment.change} sat`)));
  return el('div', {}, el('p', { class: 'kicker' }, step.actor), el('h3', {}, step.summary),
    ...Object.entries(step.values).filter(([key]) => key !== 'milestone')
      .map(([key, value]) => dataRow(key, value)),
    dataRow('Bob', `${step.balances.bob} sat · ${step.confirmations} ` +
      `confirmation${step.confirmations === 1 ? '' : 's'}`),
    dataRow('Alice', `${step.balances.alice} sat`),
    ...payments, ...step.blocks.map(blockView), ...step.nodes.map(nodeStrip), cheatsView(step));
}

type JourneyUI = Readonly<{
  start: HTMLButtonElement; back: HTMLButtonElement; next: HTMLButtonElement;
  status: HTMLElement; body: HTMLElement; progress: HTMLProgressElement;
}>;

function journeyController(ui: JourneyUI): void {
  const steps: JourneyStep[] = [];
  let position = 0;
  const show = (): void => {
    const step = steps[position]!;
    ui.body.replaceChildren(stepView(step));
    ui.back.disabled = position === 0;
    ui.next.disabled = position === steps.length - 1;
    ui.status.textContent = `${position + 1} / ${steps.length}: ${step.summary}`;
  };
  ui.back.addEventListener('click', () => { position--; show(); });
  ui.next.addEventListener('click', () => { position++; show(); });
  ui.start.addEventListener('click', () => {
    steps.length = 0; position = 0;
    ui.start.disabled = ui.back.disabled = ui.next.disabled = true;
    ui.progress.hidden = false;
    const generator = journeySteps();
    let phase = '';
    const advance = (): void => {
      try {
        const pulled = generator.next();
        if (pulled.done) {
          position = steps.findIndex(s => s.id === 'bob');
          ui.progress.hidden = true; ui.start.disabled = false; show();
          ui.status.textContent = `Setup complete. ${steps[position]!.summary}`; return;
        }
        const step = pulled.value;
        if (!step.id.startsWith('setup-') || step.values.milestone === 'true') steps.push(step);
        ui.progress.value = step.nodes[0]!.height;
        const nextPhase = step.id.startsWith('setup') ? 'setup' : step.id;
        if (phase !== nextPhase) { phase = nextPhase; ui.status.textContent = step.summary; }
        ui.body.replaceChildren(stepView(step));
        // One generator pull per frame lets progress paint and keyboard events run during setup.
        requestAnimationFrame(advance);
      } catch (error) {
        ui.status.textContent = error instanceof Error ? error.message : 'The journey could not finish.';
        ui.start.disabled = false; ui.progress.hidden = true;
      }
    };
    requestAnimationFrame(advance);
  });
}

export function journeySection(): HTMLElement {
  const ui: JourneyUI = {
    start: el('button', { type: 'button' }, 'Start'),
    back: el('button', { type: 'button', class: 'secondary' }, 'Back'),
    next: el('button', { type: 'button' }, 'Next'),
    status: liveSummary(), body: el('div', {}, 'Ready: three nodes, two miners, one payment.'),
    progress: el('progress', { max: '116', value: '0', 'aria-label': 'Simulation block height' }),
  };
  ui.back.disabled = ui.next.disabled = true;
  ui.progress.hidden = true;
  journeyController(ui);
  return section('journey', '07', 'Follow one payment', 'Regtest coins only. Every node checks raw bytes.',
    el('div', { class: 'card' }, el('div', { class: 'actions' }, ui.start, ui.back, ui.next),
      ui.progress, ui.status, ui.body));
}
