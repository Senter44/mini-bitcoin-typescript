import './htlc.css';
import { htlcSteps } from '../../src/sim/htlc-story.js';
import type { HtlcStep, HtlcSample } from '../../src/sim/htlc-story.js';
import { el, section, dataRow, liveSummary } from './dom.js';
import { scriptSandbox } from './script-sandbox.js';
import { scriptStepper } from './script-stepper.js';

function route(step: HtlcStep): HTMLElement {
  const p = step.height < 106 ? [step.htlcs.AB1, step.htlcs.BC1] : [step.htlcs.AB2, step.htlcs.BC2];
  return el('div', { class: 'htlc-route' }, el('h4', {}, 'Alice → Bob → Carol'),
    ...p.map(c => el('div', {}, el('strong', {}, `${c.sender} → ${c.receiver}: ${c.amount} sats`),
      el('p', {}, `Refund lock ${c.expiry}; first refund block ${c.expiry + 1}.`),
      dataRow('HTLC address', c.address))), dataRow('Shared SHA-256 hash', p[0]!.hash),
    el('p', {}, 'Payment 1: Bob keeps 1,000 sats as the routing fee, before on-chain transaction fees.'));
}
function timeline(): HTMLElement {
  const labels: Readonly<Record<number, string>> = { 101: 'Funding', 102: 'AB1 lock', 103: 'BC1 lock',
    104: 'Carol claims', 105: 'Bob claims', 106: 'AB2 lock', 107: 'BC2 lock', 111: 'BC2 expiry',
    112: 'Bob refunds; BC1 expiry', 116: 'AB2 expiry', 117: 'Alice refunds' };
  return el('div', {}, el('h4', {}, 'Timeline'),
    el('ol', { class: 'htlc-timeline' }, ...Array.from({ length: 17 }, (_, i) =>
      el('li', {}, `${101 + i}: ${labels[101 + i] ?? 'waiting'}`))),
    el('p', {}, 'AB1 expires at 120. BC1 expires at 112; a refund first enters block 113.'),
    el('p', {}, 'Refunds do not disable claims: after expiry, the first valid spend mined wins.'),
    el('p', {}, 'Expiries shrink along the route: Bob refunds in block 112 before Alice in block 117. '
      + 'If Carol claims at the last moment, Bob still has blocks 112–116 to claim from Alice. '
      + 'If Bob’s expiry were later than Alice’s, he could lose both coins.'));
}
function storyView(step: HtlcStep): HTMLElement {
  return el('div', {}, el('h3', {}, step.summary), el('p', {}, `Tip ${step.beforeHeight} → ${step.height}`),
    route(step), ...step.payments.map(p => el('div', { class: 'htlc-payment' },
      el('p', {}, `${p.name}: ${p.vsize} vB · ${p.weight} WU · ${p.fee} sats · ${p.rate} sat/vB`),
      dataRow('txid', p.txid))),
    ...step.blocks.map(b => el('p', {}, `Block ${b.height}: ${b.label}; fees ${b.fees} sats.`)),
    el('h4', {}, 'Tries on disposable snapshots'),
    el('ul', { class: 'htlc-tries' }, ...step.tries.map(t => el('li', {},
      el('strong', {}, `${t.code === 'accepted' ? '✓' : '✗'} ${t.label} — tip ${t.height}`),
      el('p', {}, `${t.code}: ${t.reason}`), ...(t.detail ? [el('p', {}, t.detail)] : [])))),
    el('p', {}, 'Four tries share Carol’s claim txid: wrong secret, flag 2, miner flag 2, extra item. '
      + 'The three distinct witness mutations change wtxid; the miner try reuses the flag-2 witness.'),
    ...step.samples.map(s => el('details', {}, el('summary', {}, `${s.name}: compare IDs`),
      dataRow('txid', s.txid), dataRow('wtxid', s.wtxid))),
    el('p', { class: 'muted' },
      'Limits: HTLC scripts only; no Lightning channels, invoices or routing protocol.'));
}
export function htlcSection(): HTMLElement {
  const start = el('button', { type: 'button' }, 'Start');
  const back = el('button', { type: 'button' }, 'Back');
  const next = el('button', { type: 'button' }, 'Next');
  const status = liveSummary(); const progressText = el('p');
  const progress = el('progress', { max: '117', value: '0', 'aria-label': 'HTLC setup block height' });
  const body = el('div', {}, 'Ready: route a secret-locked payment, then refund an offline payment.');
  const replay = el('div');
  let steps: HtlcStep[] = []; let position = 0;
  back.disabled = next.disabled = true; progress.hidden = true;
  const show = (): void => {
    body.replaceChildren(storyView(steps[position]!));
    back.disabled = position === 0; next.disabled = position === steps.length - 1;
    status.textContent = steps[position]!.summary;
  };
  back.addEventListener('click', () => { position--; show(); });
  next.addEventListener('click', () => { position++; show(); });
  start.addEventListener('click', () => {
    start.disabled = back.disabled = next.disabled = true; progress.hidden = false;
    replay.replaceChildren(); steps = []; const generator = htlcSteps();
    const advance = (): void => {
      try {
        const pulled = generator.next();
        if (pulled.done) {
          position = 0; show(); progress.hidden = true; start.disabled = false;
          const samples: readonly HtlcSample[] = steps.flatMap(s => s.samples);
          replay.replaceChildren(scriptStepper(samples));
          status.textContent = 'Setup complete. 117 blocks checked.';
          return;
        }
        progress.value = pulled.value.height; progressText.textContent = `Block ${pulled.value.height} / 117`;
        if (pulled.value.milestone) steps.push(pulled.value);
        requestAnimationFrame(advance);
      } catch (error) {
        status.textContent = error instanceof Error ? error.message : 'Setup failed.';
        start.disabled = false; progress.hidden = true;
      }
    };
    requestAnimationFrame(advance);
  });
  return section('htlc', '12', 'Scripts and HTLCs', 'A secret completes the route; a time lock recovers it.',
    el('div', { class: 'card htlc-card' }, el('div', { class: 'actions' }, start, back, next),
      progress, progressText, status, body, replay, timeline(), scriptSandbox()));
}
