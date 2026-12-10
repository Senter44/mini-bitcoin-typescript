import { pureSha256, bitsToTarget } from '../../src/index.js';
import type { BlockHeader } from '../../src/index.js';
import { blocks } from '../fixtures.js';
import { mineBatch } from '../lib/mining.js';
import { displayHex, duration, leadingZeroBits, plural } from '../lib/format.js';
import { el, section, labeled, textBytes, liveSummary } from './dom.js';

type Run = {
  readonly header: BlockHeader;
  readonly target: bigint;
  readonly bits: number;
  readonly started: number;
  next: number;
  hash: Uint8Array | null;
  updated: number;
};

type MiningPanels = Readonly<{
  bits: HTMLInputElement;
  bitsLabel: HTMLOutputElement;
  message: HTMLInputElement;
  start: HTMLButtonElement;
  stop: HTMLButtonElement;
  readout: HTMLElement;
  status: HTMLElement;
  summary: HTMLElement;
}>;

function hashView(hash: Uint8Array | null): HTMLElement {
  const value = hash ? displayHex(hash, true) : 'No hashes yet';
  const zeros = value.match(/^0*/u)![0].length;
  return el('code', { class: 'mined-hash' }, el('mark', {}, value.slice(0, zeros)), value.slice(zeros));
}

function success(run: Run, rate: number): HTMLElement {
  const tries = `${run.next.toLocaleString('en-US')} ${plural(run.next, 'try', 'tries')}`;
  const expected = 2 ** run.bits;
  const average = `${expected.toLocaleString('en-US')} ${plural(expected, 'try', 'tries')}`;
  const result = el(
    'div',
    {},
    el('p', { class: 'valid' }, '✓ valid for the toy target — nonce found'),
    el('p', {}, `${tries}; expected average: ${average}. This is a probability, not a deadline.`),
  );
  for (const height of [0, 100000]) {
    const target = bitsToTarget(blocks.find(fixture => fixture.height === height)!.block.header.bits);
    // Probability of a uniform hash meeting an inclusive target is (target + 1) / 2^256.
    const expectedTries = 2 ** 256 / Number(target + 1n);
    const zeros = leadingZeroBits(target);
    result.append(el(
      'p',
      {},
      `At this speed, block ${height.toLocaleString('en-US')}'s target ` +
        `(~${zeros} zero ${plural(zeros, 'bit')}): ${duration(expectedTries / rate)} on average.`,
    ));
  }
  return result;
}

function renderMining(readout: HTMLElement, run: Run): number {
  const seconds = Math.max((performance.now() - run.started) / 1000, 0.001);
  const rate = run.next / seconds;
  const hashes = Math.round(rate);
  readout.replaceChildren(
    el(
      'p',
      {},
      `Nonce ${Math.max(0, run.next - 1).toLocaleString('en-US')} · ` +
        `${hashes.toLocaleString('en-US')} ${plural(hashes, 'hash', 'hashes')}/s · ${duration(seconds)}`,
    ),
    hashView(run.hash),
  );
  return rate;
}

function setMiningControls(ui: MiningPanels, running: boolean): void {
  ui.bits.disabled = running;
  ui.message.disabled = running;
  ui.start.disabled = running;
  ui.stop.disabled = !running;
}

function finishMining(ui: MiningPanels, run: Run, found: boolean): void {
  const rate = renderMining(ui.readout, run);
  setMiningControls(ui, false);
  const exhausted = 'Nonce space exhausted. Change the message and start again.';
  ui.status.replaceChildren(found ? success(run, rate) : el('p', {}, exhausted));
  ui.summary.textContent = found
    ? `Mining complete: nonce ${(run.next - 1).toLocaleString('en-US')} is valid for the toy target.`
    : exhausted;
}

function miningRunner(ui: MiningPanels): Readonly<{ begin: (run: Run) => void; halt: () => Run | null }> {
  let active: Run | null = null;
  let timer: ReturnType<typeof setTimeout>;
  const slice = (): void => {
    const run = active;
    if (!run) return;
    const deadline = performance.now() + 16;
    do {
      const result = mineBatch(run.header, run.next, 1, run.target);
      run.next = result.next;
      run.hash = result.lastHash;
      if (result.found !== null || run.next === 0x100000000) {
        active = null;
        finishMining(ui, run, result.found !== null);
        return;
      }
    } while (performance.now() < deadline);
    if (performance.now() - run.updated >= 100) {
      renderMining(ui.readout, run);
      run.updated = performance.now();
    }
    timer = setTimeout(slice, 0);
  };
  return {
    begin: run => {
      active = run;
      timer = setTimeout(slice, 0);
    },
    halt: () => {
      clearTimeout(timer);
      const run = active;
      active = null;
      return run;
    },
  };
}

function wireMiningControls(ui: MiningPanels): void {
  const runner = miningRunner(ui);
  ui.bits.addEventListener('input', () => {
    const bits = Number(ui.bits.value);
    const tries = 2 ** bits;
    ui.bitsLabel.textContent = `${bits} zero ${plural(bits, 'bit')} · ` +
      `about ${tries.toLocaleString('en-US')} ${plural(tries, 'try', 'tries')}`;
  });
  ui.start.addEventListener('click', () => {
    const bits = Number(ui.bits.value);
    setMiningControls(ui, true);
    ui.status.textContent = 'Mining… Stop is available between 16 ms slices.';
    ui.summary.textContent = ui.status.textContent;
    const run: Run = {
      header: {
        ...blocks[0]!.block.header,
        timestamp: Math.floor(Date.now() / 1000),
        merkleRoot: pureSha256(textBytes(ui.message.value)),
      },
      bits,
      target: (1n << BigInt(256 - bits)) - 1n,
      started: performance.now(),
      next: 0,
      hash: null,
      updated: 0,
    };
    renderMining(ui.readout, run);
    runner.begin(run);
  });
  ui.stop.addEventListener('click', () => {
    const run = runner.halt();
    if (run) renderMining(ui.readout, run);
    setMiningControls(ui, false);
    ui.status.textContent = 'Stopped. Start begins a new search at nonce 0.';
    ui.summary.textContent = ui.status.textContent;
  });
}

function miningView(ui: MiningPanels): HTMLElement {
  return section(
    'mine',
    '05',
    'Find a lucky nonce',
    'The genesis header, your message hash, and the current time. ' +
      'The toy target is separate from the historical bits field; this does not mine a mainnet block.',
    el(
      'div',
      { class: 'card' },
      labeled('Required leading zero bits', ui.bits),
      ui.bitsLabel,
      labeled('Message (SHA-256 becomes the merkle root)', ui.message),
      el('div', { class: 'actions' }, ui.start, ui.stop),
      ui.readout,
      ui.status,
      ui.summary,
    ),
  );
}

export function miningSection(): HTMLElement {
  const ui: MiningPanels = {
    bits: el('input', { id: 'mine-bits', type: 'range', min: '8', max: '24', value: '16' }),
    bitsLabel: el('output', { for: 'mine-bits' }, '16 zero bits · about 65,536 tries'),
    message: el('input', { id: 'mine-message', value: 'hello from the lab' }),
    start: el('button', { type: 'button' }, 'Start mining'),
    stop: el('button', { type: 'button', class: 'secondary' }, 'Stop'),
    readout: el('div', { class: 'scene-panel' }, 'Ready to hash.'),
    status: el('div'),
    summary: liveSummary(),
  };
  wireMiningControls(ui);
  setMiningControls(ui, false);
  return miningView(ui);
}
